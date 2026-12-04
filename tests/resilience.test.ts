import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import qrcode from 'qrcode-generator'
import { DEFAULT_FEATURES } from '../shared/features.ts'
import { BEAT_MS, type SendMessage, type ServerMessage } from '../shared/protocol.ts'
import { markerTime } from '../shared/marker.ts'
import { Checkpoints, type Storage } from '../server/persistence/checkpoints.ts'
import { demoAuthorized } from '../server/security/admission.ts'
import { applyMove, shiftMatch, type Match } from '../server/game/match.ts'
import { AiService } from '../server/ai/service.ts'
import { Workshop } from '../server/rooms/workshop.ts'
import QrCode from '../src/components/QrCode.tsx'

const quiet = () => new AiService({ env: {}, log: () => {} })
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
function memory() {
  const data = new Map<string, string>()
  const store: Storage = {
    get: async key => JSON.parse(data.get(key) ?? 'null'),
    setJSON: async (key, value) => { data.set(key, JSON.stringify(value)) },
    delete: async key => { data.delete(key) },
    list: async ({ prefix }) => ({ blobs: [...data.keys()].filter(key => key.startsWith(prefix)).map(key => ({ key })) }),
  }
  return { data, store }
}
function client(service: Workshop, address: string) {
  const received: ServerMessage[] = []
  let closed = 0, nextId = 1
  const socket = service.attach({ send: raw => received.push(JSON.parse(raw)), close: code => { closed = code } }, address, '')
  socket.open()
  return {
    received, get closed() { return closed },
    send: (message: SendMessage) => socket.message(JSON.stringify({ v: 1, id: String(nextId++), ...message })),
    session: () => received.find(m => m.type === 'SESSION') as Extract<ServerMessage, { type: 'SESSION' }> | undefined,
    room: () => (received.filter(m => m.type === 'ROOM_STATE').at(-1) as Extract<ServerMessage, { type: 'ROOM_STATE' }> | undefined)?.room,
  }
}
type Inner = { rooms: Map<string, { match: Match; frozenAt?: number; dormant?: boolean }> }
const inner = (service: Workshop) => service as unknown as Inner
async function quick(service: Workshop, address = 'resilient') {
  const player = client(service, address)
  player.send({ type: 'JOIN_ROOM', mode: 'quick', name: 'Guest' })
  await wait(5)
  return player
}
async function reconnect(service: Workshop, seat: { code: string; token: string }, address = 'resilient') {
  const again = client(service, address)
  again.send({ type: 'RECONNECT', code: seat.code, token: seat.token })
  await wait(40)
  return again
}

describe('restart with frozen timers', () => {
  it('notifies clients, closes with 1012 and resumes with the remaining time intact', async () => {
    const { store } = memory()
    const service = new Workshop(new Checkpoints(store), 80, DEFAULT_FEATURES, quiet())
    await service.start()
    try {
      const player = await quick(service)
      const seat = player.session()!
      const before = player.room()!
      expect(before.phase).not.toBe('lobby')
      const remaining = before.deadline - Date.now()
      const hold = 350
      const result = await service.gracefulRestart(hold)
      expect(result.tables).toBe(1)
      expect(player.received.some(m => m.type === 'SERVER_RESTARTING')).toBe(true)
      expect(player.closed).toBe(1012)
      const again = await reconnect(service, seat)
      expect(again.session()!.player).toBe(seat.player)
      const resumed = again.room()!
      expect(resumed.code).toBe(before.code)
      expect(resumed.round).toBe(before.round)
      expect(resumed.step).toBe(before.step)
      const left = resumed.deadline - resumed.at
      expect(Math.abs(left - remaining)).toBeLessThan(250) // the 350 ms outage did not consume the clock
      expect(left).toBeGreaterThan(remaining - 250)
      expect(resumed.players.find(p => p.id === seat.player)!.connected).toBe(true)
      expect(JSON.stringify(resumed.gifts.filter(g => !g.owner))).not.toMatch(/treasure|content|owner/)
      expect(service.metrics().reconnects).toBe(1)
      // The restored workshop accepts new connections and keeps ticking.
      const fresh = await quick(service, 'newcomer')
      expect(fresh.session()).toBeDefined()
    } finally { await service.shutdown() }
  })
  it('freezes a battle: its window shifts by the outage, pending presses still count and it resolves afterwards', async () => {
    const service = new Workshop(new Checkpoints(memory().store), 80, DEFAULT_FEATURES, quiet())
    await service.start()
    try {
      const player = await quick(service, 'duel')
      const seat = player.session()!
      const room = inner(service).rooms.get(seat.code)!
      const match = room.match
      // Put the human into a stealing battle against a bot on a revealed gift.
      match.phase = 'turn'
      match.actor = seat.player
      match.deadline = Date.now() + 20_000
      const gift = match.gifts[0]
      gift.owner = match.players.find(p => p.personality)!.id
      applyMove(match, seat.player, { type: 'REQUEST_STEAL', gift: gift.id, step: match.step }, Date.now(), 0, { fair: service.tug })
      const battle = match.battle!
      battle.botTimes = {}
      const startedIn = battle.start - Date.now()
      await service.gracefulRestart(400)
      expect(inner(service).rooms.get(seat.code)!.dormant).toBe(true)
      const again = await reconnect(service, seat, 'duel')
      const resumed = again.room()!
      expect(resumed.phase).toBe('battle')
      const shifted = inner(service).rooms.get(seat.code)!.match.battle!
      expect(shifted.start - battle.start).toBeGreaterThanOrEqual(0)
      const untilStart = shifted.start - Date.now()
      expect(Math.abs(untilStart - startedIn)).toBeLessThan(300) // the battle did not start during the outage
      expect(resumed.battle!.speeds).toEqual(battle.speeds)
      expect(resumed.deadline).toBe(shifted.end + shifted.grace!)
      // Press at the moment the (shifted) seeded marker crosses beat 0's target.
      await wait(Math.max(0, shifted.start + BEAT_MS * markerTime(shifted.targets[0], shifted.speeds![0]) - Date.now()))
      again.send({ type: 'BATTLE_INPUT', step: resumed.step, ts: Date.now() })
      await wait(10)
      expect(inner(service).rooms.get(seat.code)!.match.battle!.pulls[seat.player][0]).toBeGreaterThan(.9)
      expect(inner(service).rooms.get(seat.code)!.match.tape?.at(-1)).toMatchObject({ ok: true, p: seat.player })
    } finally { await service.shutdown() }
  })
  it('does not freeze anything when the resilience flag is off', async () => {
    const service = new Workshop(new Checkpoints(memory().store), 80, { ...DEFAULT_FEATURES, resilience: false }, quiet())
    await service.start()
    try {
      const player = await quick(service, 'off')
      const seat = player.session()!
      const before = player.room()!
      await service.gracefulRestart(300)
      const resumed = (await reconnect(service, seat, 'off')).room()!
      expect(resumed.deadline).toBe(before.deadline)
      expect(inner(service).rooms.get(seat.code)!.frozenAt).toBeUndefined()
    } finally { await service.shutdown() }
  })
  it('shifts every absolute time in a match and ignores non-positive shifts', () => {
    const match = { deadline: 1000, botAt: 900, reveal: { gift: 'x', player: 'p', at: 800, until: 1000 }, battle: { start: 500, end: 3500, botTimes: { a: [600, -1, 700] }, last: { a: 650 } } } as unknown as Match
    shiftMatch(match, 0); shiftMatch(match, -5); shiftMatch(match, NaN)
    expect(match.deadline).toBe(1000)
    shiftMatch(match, 100)
    expect(match).toMatchObject({ deadline: 1100, botAt: 1000, reveal: { at: 900, until: 1100 }, battle: { start: 600, end: 3600, botTimes: { a: [700, -1, 800] }, last: { a: 750 } } })
  })
})
describe('demo restart endpoint authorization', () => {
  it('exists only with DEMO_MODE=1, a long enough secret and an exact header', () => {
    const secret = 'correct-horse-battery'
    const env = { DEMO_MODE: '1', DEMO_SECRET: secret }
    expect(demoAuthorized(env, secret)).toBe(true)
    expect(demoAuthorized({ ...env, DEMO_MODE: undefined }, secret)).toBe(false)
    expect(demoAuthorized({ ...env, DEMO_MODE: '0' }, secret)).toBe(false)
    expect(demoAuthorized({ DEMO_MODE: '1' }, secret)).toBe(false)
    expect(demoAuthorized({ DEMO_MODE: '1', DEMO_SECRET: 'short' }, 'short')).toBe(false)
    expect(demoAuthorized(env, null)).toBe(false)
    expect(demoAuthorized(env, '')).toBe(false)
    expect(demoAuthorized(env, secret + 'x')).toBe(false)
    expect(demoAuthorized(env, 'correct-horse-batterz')).toBe(false)
  })
})
describe('invitation QR code', () => {
  const link = 'https://rattle-and-steal.netlify.app/?table=ABCD2'
  it('renders an inline SVG with correct finder patterns and no external references', () => {
    const html = renderToStaticMarkup(createElement(QrCode, { value: link, label: 'QR code that opens table ABCD2' }))
    expect(html).toContain('<svg')
    expect(html).toContain('role="img"')
    expect(html).toContain('aria-label="QR code that opens table ABCD2"')
    expect(html).toMatch(/<path d="M\d+ \d+h1v1h-1z/)
    expect(html).not.toMatch(/<image|<img|href=|src=|http/)
    expect(renderToStaticMarkup(createElement(QrCode, { value: link, label: 'x' }))).toContain(html.match(/d="([^"]+)"/)![1])
    const code = qrcode(0, 'M')
    code.addData(link)
    code.make()
    const n = code.getModuleCount()
    expect(n).toBeGreaterThanOrEqual(29)
    expect(n).toBeLessThanOrEqual(41)
    for (const [row0, col0] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
      for (let i = 0; i < 7; i++) for (let j = 0; j < 7; j++) {
        const ring = i === 0 || i === 6 || j === 0 || j === 6, core = i >= 2 && i <= 4 && j >= 2 && j <= 4
        expect(code.isDark(row0 + i, col0 + j), `finder ${row0},${col0} @${i},${j}`).toBe(ring || core)
      }
    }
  })
})
