import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_FEATURES } from '../shared/features.ts'
import { ClientSchema } from '../shared/client-schema.ts'
import { EMOTES } from '../shared/crowd.ts'
import { VERSION, type SendMessage, type ServerMessage } from '../shared/protocol.ts'
import { AiService } from '../server/ai/service.ts'
import { applyMove, type Match } from '../server/game/match.ts'
import { Checkpoints } from '../server/persistence/checkpoints.ts'
import { Workshop } from '../server/rooms/workshop.ts'

const quiet = () => new AiService({ env: {}, log: () => {} })
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
type Inner = { rooms: Map<string, { match: Match; crowd?: { fans: Set<unknown>; predictions: Map<string, unknown> } }>; commit(room: unknown): void; context(room: unknown): never }
const inner = (service: Workshop) => service as unknown as Inner
function client(service: Workshop, address: string) {
  const received: ServerMessage[] = []
  let closed = 0, nextId = 1
  const socket = service.attach({ send: raw => received.push(JSON.parse(raw)), close: code => { closed = code } }, address, '')
  socket.open()
  return {
    received, get closed() { return closed }, close: () => socket.close(),
    send: (message: SendMessage) => socket.message(JSON.stringify({ v: 1, id: String(nextId++), ...message })),
    raw: (text: string) => socket.message(text),
    session: () => received.find(m => m.type === 'SESSION') as Extract<ServerMessage, { type: 'SESSION' }> | undefined,
    room: () => (received.filter(m => m.type === 'ROOM_STATE').at(-1) as Extract<ServerMessage, { type: 'ROOM_STATE' }> | undefined)?.room,
    of: <T extends ServerMessage['type']>(type: T) => received.filter((m): m is Extract<ServerMessage, { type: T }> => m.type === type),
    errors: () => received.filter((m): m is Extract<ServerMessage, { type: 'ERROR' }> => m.type === 'ERROR').map(m => m.message),
  }
}
// Four humans fill a public table, which starts at once.
async function publicTable(service: Workshop) {
  const players = Array.from({ length: 4 }, (_, i) => client(service, 'player-' + i))
  for (const player of players) player.send({ type: 'JOIN_ROOM', mode: 'public', name: 'Player' + (players.indexOf(player) + 1) })
  await wait(5)
  const code = players[0].session()!.code
  return { players, code, room: inner(service).rooms.get(code)! }
}
async function fanAt(service: Workshop, code: string, address: string) {
  const fan = client(service, address)
  fan.send({ type: 'WATCH_ROOM', code })
  await wait(5)
  return fan
}
// Put two humans into a tug and let the room's own timer drive it.
function startTug(service: Workshop, room: ReturnType<typeof inner>['rooms'] extends Map<string, infer R> ? R : never, attacker: string, defender: string) {
  const { match } = room
  match.phase = 'turn'; match.actor = attacker; match.deadline = Date.now() + 20_000
  match.gifts[0].owner = defender
  applyMove(match, attacker, { type: 'REQUEST_STEAL', gift: match.gifts[0].id, step: match.step }, Date.now(), 0, inner(service).context(room))
  match.battle!.botTimes = {}
  inner(service).commit(room)
  return match.battle!
}
afterEach(() => { delete process.env.SPECTATOR_CAP })

describe('crowd mode privacy', () => {
  it('gives spectators only the public view, never a cue, token or hidden gift', async () => {
    const service = new Workshop(new Checkpoints(), 80, DEFAULT_FEATURES, quiet())
    await service.start()
    try {
      const { players, code, room } = await publicTable(service)
      const fan = await fanAt(service, code, 'fan-1')
      expect(fan.of('WATCHING')).toHaveLength(1)
      expect(fan.session()).toBeUndefined()
      const actor = players.find(p => p.session()!.player === room.match.actor)!
      actor.send({ type: 'INSPECT_GIFT', step: room.match.step, gift: room.match.gifts[0].id })
      actor.send({ type: 'SHAKE_GIFT', step: room.match.step, gift: room.match.gifts[0].id, intensity: .8, pan: 0 })
      expect(actor.of('GIFT_SOUND_CUE')).toHaveLength(1)
      actor.send({ type: 'SELECT_GIFT', step: room.match.step, gift: room.match.gifts[1].id })
      await wait(10)
      const allowed = new Set(['READY', 'CLOCK', 'WATCHING', 'ROOM_STATE', 'BATTLE_STATE', 'CROWD', 'CROWD_BOARD', 'PREDICT_RESULT', 'PONG', 'ERROR'])
      expect(fan.received.every(m => allowed.has(m.type))).toBe(true)
      const states = fan.of('ROOM_STATE')
      expect(states.length).toBeGreaterThan(1)
      for (const { room: view } of states) {
        expect(view.inspected).toEqual([])
        for (const gift of view.gifts.filter(g => !g.owner)) expect(Object.keys(gift).sort()).toEqual(['contests', 'id', 'slot', 'style'])
      }
      const text = JSON.stringify(fan.received.filter(m => m.type !== 'READY'))
      for (const player of players) expect(text).not.toContain(player.session()!.token)
      expect(text).not.toMatch(/GIFT_SOUND_CUE|acoustic|"material"|hollowness/)
      expect(text).not.toContain(room.match.seed)
      expect(fan.room()!.gifts.find(g => g.owner)?.treasure).toBeDefined() // an opened gift is public, as it is for players
    } finally { await service.shutdown() }
  })
  it('refuses tables that cannot be watched, a full house, and the flag being off', async () => {
    process.env.SPECTATOR_CAP = '3'
    const service = new Workshop(new Checkpoints(), 80, DEFAULT_FEATURES, quiet())
    await service.start()
    try {
      const quick = client(service, 'solo')
      quick.send({ type: 'JOIN_ROOM', mode: 'quick' })
      const watcher = await fanAt(service, quick.session()!.code, 'w0')
      expect(watcher.errors()).toContain('This table cannot be watched.')
      expect((await fanAt(service, 'ZZZZZ', 'w1')).errors()).toContain('This table cannot be watched.')
      const { code } = await publicTable(service)
      const fans = []
      for (let i = 0; i < 3; i++) fans.push(await fanAt(service, code, 'f' + i))
      expect(fans.every(f => f.of('WATCHING').length === 1)).toBe(true)
      const late = await fanAt(service, code, 'late')
      expect(late.errors()).toContain('This table is full of fans. Try again in a moment.')
      fans[0].close()
      expect((await fanAt(service, code, 'replacement')).of('WATCHING')).toHaveLength(1)
    } finally { await service.shutdown() }
    const off = new Workshop(new Checkpoints(), 80, { ...DEFAULT_FEATURES, crowd: false }, quiet())
    await off.start()
    try {
      const { code } = await publicTable(off)
      expect((await fanAt(off, code, 'x')).errors()).toContain('This table cannot be watched.')
      expect(off.publicTables('x')).toEqual([])
    } finally { await off.shutdown() }
  })
  it('lists public tables with codes and counts only', async () => {
    const service = new Workshop(new Checkpoints(), 80, DEFAULT_FEATURES, quiet())
    await service.start()
    try {
      const { code } = await publicTable(service)
      const priv = client(service, 'priv')
      priv.send({ type: 'JOIN_ROOM', mode: 'private', name: 'SecretName' })
      await fanAt(service, code, 'f')
      const listing = service.publicTables('lister')
      expect(listing).toEqual([{ code, phase: 'turn', round: 1, players: 4, fans: 1 }])
      expect(JSON.stringify(listing)).not.toMatch(/Player|SecretName/)
      for (let i = 0; i < 70; i++) service.publicTables('lister')
      expect(service.publicTables('lister')).toEqual([])
    } finally { await service.shutdown() }
  })
})
describe('spectators have no effect on the game', () => {
  it('ignores every gameplay message from a spectator and leaves the match untouched', async () => {
    const service = new Workshop(new Checkpoints(), 80, DEFAULT_FEATURES, quiet())
    await service.start()
    try {
      const { code, room } = await publicTable(service)
      const fan = await fanAt(service, code, 'fan')
      const before = JSON.stringify(room.match)
      const { step, gifts } = room.match
      for (const message of [
        { type: 'SELECT_GIFT', step, gift: gifts[0].id }, { type: 'SHAKE_GIFT', step, gift: gifts[0].id, intensity: .5, pan: 0 },
        { type: 'INSPECT_GIFT', step, gift: gifts[0].id }, { type: 'REQUEST_STEAL', step, gift: gifts[0].id }, { type: 'BATTLE_INPUT', step, ts: Date.now() },
        { type: 'PLAYER_READY' }, { type: 'SET_THEME', theme: 'hax' }, { type: 'JOIN_ROOM', mode: 'quick' }, { type: 'RECONNECT', code, token: 'x'.repeat(43) },
      ] as SendMessage[]) fan.send(message)
      for (const emote of EMOTES) { fan.send({ type: 'EMOTE', emote }); await wait(1) }
      fan.send({ type: 'PREDICT', step, side: 'attacker' })
      expect(JSON.stringify(room.match)).toBe(before)
      expect(fan.of('GIFT_SOUND_CUE' as never)).toHaveLength(0)
      expect(fan.of('SESSION')).toHaveLength(0)
    } finally { await service.shutdown() }
  })
  it('validates spectator messages: unknown emotes, bad predictions and oversized frames', async () => {
    const base = { v: VERSION, id: 'x' }
    expect(ClientSchema.safeParse({ ...base, type: 'EMOTE', emote: 'cheer' }).success).toBe(true)
    for (const bad of [{ emote: 'confetti' }, { emote: 5 }, { emote: 'cheer', extra: 1 }, {}]) expect(ClientSchema.safeParse({ ...base, type: 'EMOTE', ...bad }).success, JSON.stringify(bad)).toBe(false)
    expect(ClientSchema.safeParse({ ...base, type: 'PREDICT', step: 3, side: 'attacker' }).success).toBe(true)
    for (const bad of [{ side: 'nobody' }, { step: -1 }, { step: 1.5 }, { step: 'a' }]) expect(ClientSchema.safeParse({ ...base, type: 'PREDICT', step: 1, side: 'defender', ...bad }).success, JSON.stringify(bad)).toBe(false)
    expect(ClientSchema.safeParse({ ...base, type: 'WATCH_ROOM', code: 'abcde' }).success).toBe(false)
    expect(EMOTES).toHaveLength(8)
    const service = new Workshop(new Checkpoints(), 80, DEFAULT_FEATURES, quiet())
    await service.start()
    try {
      const { code } = await publicTable(service)
      const fan = await fanAt(service, code, 'fan')
      fan.send({ type: 'EMOTE', emote: 'cheer' })
      fan.raw('x'.repeat(2500))
      expect(fan.closed).toBe(1009)
    } finally { await service.shutdown() }
  })
})
describe('emotes', () => {
  it('limits each socket to two a second and coalesces a crowd into one broadcast per flush', async () => {
    const service = new Workshop(new Checkpoints(), 80, DEFAULT_FEATURES, quiet())
    await service.start()
    try {
      const { players, code } = await publicTable(service)
      const fans = []
      for (let i = 0; i < 40; i++) fans.push(await fanAt(service, code, 'crowd-' + i))
      for (const fan of fans) for (let n = 0; n < 5; n++) fan.send({ type: 'EMOTE', emote: n % 2 ? 'fire' : 'cheer' }) // five at once, only the first counts
      await wait(320)
      const messages = fans[0].of('CROWD')
      expect(messages).toHaveLength(1)
      expect(Object.values(messages[0].counts).reduce((a, b) => a + (b ?? 0), 0)).toBe(40)
      expect(messages[0].counts).toEqual({ cheer: 40 })
      expect(messages[0].energy).toBeGreaterThan(0)
      expect(messages[0].energy).toBeLessThanOrEqual(1)
      expect(messages[0].fans).toBe(40)
      expect(players[0].of('CROWD')).toHaveLength(1) // players see the crowd energy as well
      await wait(520)
      fans[0].send({ type: 'EMOTE', emote: 'bell' })
      await wait(300)
      expect(fans[1].of('CROWD').at(-1)!.counts).toEqual({ bell: 1 })
    } finally { await service.shutdown() }
  })
  it('drops emote broadcasts for a socket under backpressure instead of closing or queueing', async () => {
    const service = new Workshop(new Checkpoints(), 80, DEFAULT_FEATURES, quiet())
    await service.start()
    try {
      const { code } = await publicTable(service)
      const sent: string[] = []
      let closed = 0
      const slow = service.attach({ send: (raw: string) => sent.push(raw), close: (c: number) => { closed = c }, bufferedAmount: 50_000 } as never, 'slow', '')
      slow.open()
      slow.message(JSON.stringify({ v: 1, id: 'w', type: 'WATCH_ROOM', code }))
      await wait(5)
      const healthy = await fanAt(service, code, 'ok')
      healthy.send({ type: 'EMOTE', emote: 'heart' })
      await wait(300)
      expect(healthy.of('CROWD')).toHaveLength(1)
      expect(sent.some(raw => raw.includes('"type":"CROWD"'))).toBe(false)
      expect(closed).toBe(0)
    } finally { await service.shutdown() }
  })
  it('does not starve the battle tick or the event loop while 100 spectators flood emotes', async () => {
    const service = new Workshop(new Checkpoints(), 80, DEFAULT_FEATURES, quiet())
    await service.start()
    try {
      const { players, code, room } = await publicTable(service)
      const fans = []
      for (let i = 0; i < 100; i++) fans.push(await fanAt(service, code, 'flood-' + i))
      startTug(service, room, players[0].session()!.player, players[1].session()!.player)
      const base = players[2].of('BATTLE_STATE').length
      let worst = 0, last = performance.now()
      const probe = setInterval(() => { const now = performance.now(); worst = Math.max(worst, now - last); last = now }, 5)
      const polite = fans.slice(0, 80), rude = fans.slice(80)
      const started = performance.now()
      let sent = 0, round = 0
      while (performance.now() - started < 700) {
        // Polite fans press an emote button about four times a second, which is twice what the server allows.
        if (round++ % 12 === 0) for (const fan of polite) { fan.send({ type: 'EMOTE', emote: EMOTES[sent++ % 8] }) }
        // Rude fans hammer the socket far beyond its message rate and must be disconnected without costing the table anything.
        for (const fan of rude) { fan.send({ type: 'EMOTE', emote: 'fire' }); fan.send({ type: 'EMOTE', emote: 'fire' }); sent += 2 }
        await wait(20)
      }
      clearInterval(probe)
      const ticks = players[2].of('BATTLE_STATE').length - base
      expect(sent).toBeGreaterThan(1000)
      expect(ticks).toBeGreaterThanOrEqual(10) // about 25 a second when idle
      expect(worst).toBeLessThan(120)
      expect(players[2].of('CROWD').length).toBeLessThanOrEqual(5) // one broadcast per 250 ms, not one per emote
      expect(rude.filter(f => f.closed === 1008).length).toBe(20)
      expect(polite.filter(f => f.closed === 0).length).toBe(80)
      expect(room.crowd!.fans.size).toBe(80)    } finally { await service.shutdown() }
  })
})
describe('predictions', () => {
  it('scores spectators who pick the winner of a tug, closes the window and keeps a leaderboard', async () => {
    const service = new Workshop(new Checkpoints(), 80, DEFAULT_FEATURES, quiet())
    await service.start()
    try {
      const { players, code, room } = await publicTable(service)
      const [right, wrong, idle] = [await fanAt(service, code, 'r'), await fanAt(service, code, 'w'), await fanAt(service, code, 'i')]
      const attacker = players[0].session()!.player, defender = players[1].session()!.player
      right.send({ type: 'PREDICT', step: room.match.step, side: 'attacker' })
      expect(right.errors()).toContain('Predictions for this tug are closed.') // no tug yet
      const battle = startTug(service, room, attacker, defender)
      const step = room.match.step
      right.send({ type: 'PREDICT', step, side: 'defender' })
      right.send({ type: 'PREDICT', step, side: 'attacker' }) // changing your mind is allowed until the window closes
      wrong.send({ type: 'PREDICT', step, side: 'defender' })
      wrong.send({ type: 'PREDICT', step: step + 5, side: 'attacker' })
      expect(wrong.errors()).toContain('Predictions for this tug are closed.')
      expect(room.crowd!.predictions.size).toBe(2)
      battle.pulls[attacker] = [1, 1, 1, 1]
      battle.end = Date.now() + 40; battle.grace = 0; room.match.deadline = battle.end
      inner(service).commit(room)
      await wait(300)
      expect(room.match.phase).toBe('replacement')
      expect(right.of('PREDICT_RESULT')).toEqual([expect.objectContaining({ correct: true, gained: 10, points: 10, side: 'attacker' })])
      expect(wrong.of('PREDICT_RESULT')).toEqual([expect.objectContaining({ correct: false, gained: 0, points: 0 })])
      expect(idle.of('PREDICT_RESULT')).toHaveLength(0)
      const board = idle.of('CROWD_BOARD').at(-1)!
      expect(board.board).toEqual([{ name: expect.stringMatching(/^Fan \d{3}$/), points: 10 }])
      expect(board.points).toBe(0)
      expect(right.of('CROWD_BOARD').at(-1)!.points).toBe(10)
      expect(room.crowd!.predictions.size).toBe(0)
      expect(room.match.gifts[0].owner).toBe(attacker) // the players decided it, not the crowd
    } finally { await service.shutdown() }
  })
})
describe('crowd and restarts', () => {
  it('closes spectators with 1012 on restart and lets them watch again afterwards', async () => {
    const service = new Workshop(new Checkpoints(), 80, DEFAULT_FEATURES, quiet())
    await service.start()
    try {
      const { code, room } = await publicTable(service)
      const fan = await fanAt(service, code, 'fan')
      await service.gracefulRestart(0)
      expect(fan.closed).toBe(1012)
      expect(room.crowd).toBeUndefined()
      const again = await fanAt(service, code, 'fan-again')
      expect(again.of('WATCHING')).toHaveLength(1)
      expect(again.room()!.code).toBe(code)
      expect(JSON.stringify(again.received)).not.toMatch(/token|GIFT_SOUND_CUE/)
    } finally { await service.shutdown() }
  })
})
