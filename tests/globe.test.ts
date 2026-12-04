import { describe, expect, it } from 'vitest'
import { DEFAULT_FEATURES } from '../shared/features.ts'
import { FICTIONAL_CITIES, GLOBE_RING, isGlobeEvent, type GlobeEvent, type GlobeMessage, type Place } from '../shared/globe.ts'
import { BEAT_MS, type SendMessage, type ServerMessage } from '../shared/protocol.ts'
import { heistOfTheMatch, isReplayRecord, REPLAY_ID, type ReplayRecord } from '../shared/replay.ts'
import { markerTime } from '../shared/marker.ts'
import { AiService } from '../server/ai/service.ts'
import { GlobeFeed, placeFor } from '../server/globe/feed.ts'
import { advance, applyMove, createMatch, nextWake, publicPlayers, snapshot, startMatch, type Match } from '../server/game/match.ts'
import { Checkpoints, type Storage } from '../server/persistence/checkpoints.ts'
import { buildReplay, REPLAY_TTL } from '../server/replay/build.ts'
import { Workshop } from '../server/rooms/workshop.ts'

const quiet = () => new AiService({ env: {}, log: () => {} })
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
const delhi: Place = { label: 'India', lat: 21, lon: 78, real: true }
const viewer = () => { const sent: GlobeMessage[] = []; return { sent, send: (raw: string) => { sent.push(JSON.parse(raw)) }, close: () => {}, bufferedAmount: 0 } }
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

describe('Heist Globe feed', () => {
  it('keeps a bounded ring, coarsens coordinates and only ever carries places', () => {
    const feed = new GlobeFeed()
    for (let i = 0; i < 260; i++) feed.push({ label: 'A', lat: 12.3456, lon: 98.7654, real: false }, { label: 'B', lat: -33.9, lon: 151.2, real: false }, 1000 + i * 1000)
    expect(feed.ring).toHaveLength(GLOBE_RING)
    const event = feed.ring.at(-1)!
    expect(Object.keys(event).sort()).toEqual(['from', 'id', 'to', 'ts'])
    expect(Object.keys(event.from).sort()).toEqual(['label', 'lat', 'lon', 'real'])
    expect([event.from.lat, event.from.lon, event.to.lat, event.to.lon].every(Number.isInteger)).toBe(true)
    expect(isGlobeEvent(event)).toBe(true)
    expect(isGlobeEvent({ ...event, from: { ...event.from, lat: 91 } })).toBe(false)
    expect(isGlobeEvent({ ...event, extra: 1, id: 1.5 })).toBe(false)
  })
  it('rate-limits a burst, fans out to viewers, sends a snapshot on connect and caps viewers', () => {
    const feed = new GlobeFeed()
    const a = viewer()
    expect(feed.attach(a)).toBe(true)
    expect(a.sent[0]).toMatchObject({ type: 'GLOBE_SNAPSHOT', events: [] })
    let accepted = 0
    for (let i = 0; i < 50; i++) if (feed.push(FICTIONAL_CITIES[0], FICTIONAL_CITIES[1], 5000)) accepted++
    expect(accepted).toBe(5)
    expect(feed.dropped).toBe(45)
    expect(a.sent.filter(m => m.type === 'GLOBE_EVENT')).toHaveLength(5)
    const late = viewer()
    feed.attach(late)
    expect((late.sent[0] as { events: GlobeEvent[] }).events).toHaveLength(5)
    const slow = { ...viewer(), bufferedAmount: 1e6 }
    feed.attach(slow)
    feed.push(FICTIONAL_CITIES[2], FICTIONAL_CITIES[3], 99_000)
    expect(slow.sent.filter(m => m.type === 'GLOBE_EVENT')).toHaveLength(0)
    const crowd = new GlobeFeed()
    let admitted = 0
    for (let i = 0; i < 230; i++) if (crowd.attach(viewer())) admitted++
    expect(admitted).toBe(200)
  })
  it('restores a saved ring but drops anything malformed', () => {
    const feed = new GlobeFeed()
    feed.load([{ id: 4, ts: 1, from: delhi, to: FICTIONAL_CITIES[0] }, { nope: true }, 'x', { id: 5, ts: 2, from: { ...delhi, lat: 500 }, to: delhi }])
    expect(feed.ring).toHaveLength(1)
    expect(feed.push(delhi, FICTIONAL_CITIES[1], 9)!.id).toBe(5)
    feed.load('not an array')
    expect(feed.ring).toHaveLength(2)
  })
  it('turns a consenting player into a country centroid and nothing finer', () => {
    expect(placeFor('India', 'IN')).toEqual({ label: 'India', lat: 21, lon: 78, real: true })
    expect(placeFor('Germany <b>', 'de')).toMatchObject({ label: 'Germany b', lat: 51, lon: 10 })
    expect(placeFor('Nowhere', 'ZZ')).toBeUndefined()
    expect(placeFor('', 'IN')).toBeUndefined()
    expect(placeFor('x'.repeat(200), 'FR')!.label).toHaveLength(40)
    expect(FICTIONAL_CITIES.length).toBeGreaterThanOrEqual(15)
    expect(FICTIONAL_CITIES.every(city => !city.real)).toBe(true)
  })
})

type Inner = { rooms: Map<string, { match: Match }>; context(room: unknown): never }
const inner = (service: Workshop) => service as unknown as Inner
function client(service: Workshop, address: string, geo?: { country?: string; countryName?: string }) {
  const received: ServerMessage[] = []
  let nextId = 1
  const socket = service.attach({ send: raw => received.push(JSON.parse(raw)), close: () => {} }, address, geo?.countryName ?? '', geo)
  socket.open()
  return {
    received,
    send: (message: SendMessage) => socket.message(JSON.stringify({ v: 1, id: String(nextId++), ...message })),
    session: () => received.find(m => m.type === 'SESSION') as Extract<ServerMessage, { type: 'SESSION' }> | undefined,
  }
}
// Gives the human a tug against a bot for a revealed gift and lets the human win it on time.
async function stealOnce(service: Workshop, who: ReturnType<typeof client>, win = true) {
  const seat = who.session()!
  const room = inner(service).rooms.get(seat.code)!
  const match = room.match
  const ctx = inner(service).context(room) as never as Parameters<typeof applyMove>[5]
  match.phase = 'turn'; match.actor = seat.player; match.deadline = Date.now() + 20_000
  const gift = match.gifts[0]
  gift.owner = match.players.find(p => p.personality)!.id
  applyMove(match, seat.player, { type: 'REQUEST_STEAL', gift: gift.id, step: match.step }, Date.now(), 0, ctx)
  const battle = match.battle!
  battle.botTimes = {}
  if (win) battle.targets.forEach((target, i) => {
    const claimed = battle.start + BEAT_MS * (i + markerTime(target, battle.speeds?.[i]))
    applyMove(match, seat.player, { type: 'BATTLE_INPUT', step: match.step, ts: claimed }, claimed + 5, 5, ctx)
  })
  advance(match, battle.end + (battle.grace ?? 0) + 1, ctx)
  return match
}
describe('steals reach the globe anonymously', () => {
  it('publishes fictional towns for players who did not opt in, with no ids, names or places of the table', async () => {
    const service = new Workshop(new Checkpoints(memory().store), 80, DEFAULT_FEATURES, quiet())
    await service.start()
    try {
      const wall = viewer()
      expect(service.canWatchGlobe('viewer')).toBe(true)
      const link = service.attachGlobe(wall)
      link.open()
      const player = client(service, 'p1', { country: 'IN', countryName: 'India' })
      player.send({ type: 'JOIN_ROOM', mode: 'quick', name: 'SecretNickname' })
      await stealOnce(service, player)
      const events = wall.sent.filter((m): m is Extract<GlobeMessage, { type: 'GLOBE_EVENT' }> => m.type === 'GLOBE_EVENT')
      expect(events).toHaveLength(1)
      const text = JSON.stringify(wall.sent)
      expect(text).not.toMatch(/SecretNickname|India|"real":true/)
      expect(text).not.toContain(player.session()!.player)
      expect(text).not.toContain(player.session()!.token)
      expect(text).not.toContain('Hoarder')
      expect(events[0].event.from.real).toBe(false)
      expect(events[0].event.to.real).toBe(false)
      expect(events[0].event.from.label).not.toBe(events[0].event.to.label)
      link.message('x'.repeat(100)) // a viewer cannot send anything meaningful
      expect(service.globe.viewerCount).toBe(0)
    } finally { await service.shutdown() }
  })
  it('shows only the country, at its centroid, for a player who opted in with the shipping-tag consent', async () => {
    const service = new Workshop(new Checkpoints(memory().store), 80, DEFAULT_FEATURES, quiet())
    await service.start()
    try {
      const optedIn = client(service, 'p2', { country: 'IN', countryName: 'India' })
      optedIn.send({ type: 'JOIN_ROOM', mode: 'quick', name: 'Priya', location: true })
      await stealOnce(service, optedIn)
      const event = service.globe.ring[0]
      expect(event.to).toEqual({ label: 'India', lat: 21, lon: 78, real: true })
      expect(event.from.real).toBe(false)
      expect(JSON.stringify(event)).not.toContain('Priya')
      const silent = client(service, 'p3', { country: 'IN', countryName: 'India' })
      silent.send({ type: 'JOIN_ROOM', mode: 'quick', name: 'Quiet' }) // no location consent
      await stealOnce(service, silent)
      expect(service.globe.ring[1].to.real).toBe(false)
      const noGeo = client(service, 'p4')
      noGeo.send({ type: 'JOIN_ROOM', mode: 'quick', name: 'NoGeo', location: true }) // consent but nowhere to place them
      await stealOnce(service, noGeo)
      expect(service.globe.ring[2].to.real).toBe(false)
    } finally { await service.shutdown() }
  })
  it('stays silent when the flag is off, when the tug is defended, and refuses new viewers', async () => {
    const off = new Workshop(new Checkpoints(memory().store), 80, { ...DEFAULT_FEATURES, globe: false }, quiet())
    await off.start()
    try {
      const player = client(off, 'q1')
      player.send({ type: 'JOIN_ROOM', mode: 'quick' })
      await stealOnce(off, player)
      expect(off.globe.ring).toHaveLength(0)
      expect(off.canWatchGlobe('v')).toBe(false)
    } finally { await off.shutdown() }
    const on = new Workshop(new Checkpoints(memory().store), 80, DEFAULT_FEATURES, quiet())
    await on.start()
    try {
      const player = client(on, 'q2')
      player.send({ type: 'JOIN_ROOM', mode: 'quick' })
      const match = await stealOnce(on, player, false)
      expect(match.events.some(event => event.kind === 'defend')).toBe(true)
      expect(on.globe.ring).toHaveLength(0)
      for (let i = 0; i < 30; i++) on.canWatchGlobe('flood')
      expect(on.canWatchGlobe('flood')).toBe(false)
    } finally { await on.shutdown() }
  })
  it('saves the ring and restores it after a restart', async () => {
    const { store } = memory()
    const first = new Workshop(new Checkpoints(store), 80, DEFAULT_FEATURES, quiet())
    await first.start()
    const player = client(first, 'r1')
    player.send({ type: 'JOIN_ROOM', mode: 'quick' })
    await stealOnce(first, player)
    await first.shutdown()
    await wait(20)
    const second = new Workshop(new Checkpoints(store), 80, DEFAULT_FEATURES, quiet())
    await second.start()
    try {
      expect(second.globe.ring).toHaveLength(1)
      expect(isGlobeEvent(second.globe.ring[0])).toBe(true)
    } finally { await second.shutdown() }
  })
})

const date = 1765000000000
function finishedMatch(seed: number) {
  const match = createMatch('RPLAY', 'quick', 'unique-secret-seed-' + seed)
  match.players.push({ id: 'human', name: 'Wren', connected: false, steals: 0 })
  startMatch(match, date)
  let now = date, ticks = 0
  while (match.phase !== 'results' && ticks++ < 1500) { now = nextWake(match, now); advance(match, now) }
  return match
}
describe('replay records', () => {
  it('builds a public timeline with no seed, token, address or place, and the schema 2 archive keeps audit data server-side', () => {
    const match = finishedMatch(11)
    match.replayId = 'AbCdEfGhIjKlMnOp'
    const record = buildReplay(match, match.replayId, date)
    expect(isReplayRecord(record)).toBe(true)
    const text = JSON.stringify(record)
    expect(text).not.toContain(match.seed)
    expect(text).not.toMatch(/token|seed|destination|actions|address|place/)
    expect(record.players).toHaveLength(4)
    expect(record.timeline.filter(entry => entry.t === 'round')).toHaveLength(2)
    expect(record.timeline.filter(entry => entry.t === 'reveal').length + record.timeline.filter(entry => entry.t === 'battle').length).toBeGreaterThan(4)
    for (const entry of record.timeline) if (entry.t === 'battle') {
      expect(Object.keys(entry.forces).sort()).toEqual([entry.attacker, entry.defender].sort())
      expect(entry.forces[entry.attacker]).toHaveLength(4)
      expect([entry.attacker, entry.defender]).toContain(entry.winner)
    }
    const scores = publicPlayers(match)
    expect(record.players.map(p => p.score).sort()).toEqual(scores.map(p => p.score).sort())
  })
  it('archives schema 2 next to the original text log', async () => {
    const { data, store } = memory()
    const checkpoints = new Checkpoints(store)
    const match = finishedMatch(12)
    checkpoints.archive({ schema: 1, match, seats: {}, expires: 0 }, { winners: match.winners }, { matches: 1 })
    await checkpoints.drain()
    const key = [...data.keys()].find(k => k.startsWith('match/'))!
    const row = JSON.parse(data.get(key)!)
    expect(row).toMatchObject({ schema: 2, mode: 'quick', seed: match.seed })
    expect(row.events.length).toBeGreaterThan(0)
    expect(row.timeline.length).toBeGreaterThan(0)
    expect(Array.isArray(row.tape)).toBe(true)
  })
  it('picks the closest, most valuable tug as the heist of the match', () => {
    const treasure = (name: string, value: number) => ({ name, value, model: 'watch', rarity: 'Curio' })
    const battle = (attacker: number[], defender: number[], gift: ReturnType<typeof treasure>, winner: string) =>
      ({ t: 'battle' as const, at: 1, attacker: 'a', defender: 'b', gift, targets: [.5, .5, .5, .5], forces: { a: attacker, b: defender }, winner })
    const record = { timeline: [
      { t: 'round' as const, at: 0, round: 1 },
      battle([.9, .9, .9, .9], [.1, .1, .1, .1], treasure('Blowout', 100), 'a'),
      battle([.5, .5, .5, .5], [.49, .5, .5, .5], treasure('Photo finish', 70), 'a'),
      battle([.5, .5, .5, .5], [.5, .5, .5, .52], treasure('Cheap tie', 5), 'b'),
    ] }
    const heist = heistOfTheMatch(record)!
    expect(heist.gift.name).toBe('Photo finish')
    expect(heist.stolen).toBe(true)
    expect(heist.margin).toBeLessThan(.01)
    expect(heistOfTheMatch({ timeline: [{ t: 'round', at: 0, round: 1 }] })).toBeUndefined()
  })
  it('exposes the replay id and heist only when the match is over', () => {
    const match = finishedMatch(13)
    match.replayId = 'AbCdEfGhIjKlMnOp'
    expect(Object.keys(snapshot(match, 'human', date))).toEqual(expect.arrayContaining(['replay', 'heist']))
    const view = snapshot(match, 'human', date)
    expect(view.replay).toBe('AbCdEfGhIjKlMnOp')
    if (view.heist) expect(Object.keys(view.heist).sort()).toEqual(['attacker', 'defender', 'gift', 'margin', 'stolen', 'value'])
    const live = createMatch('LIVE1', 'quick', 5)
    live.players.push({ id: 'human', name: 'W', connected: false, steals: 0 })
    startMatch(live, date)
    live.replayId = 'AbCdEfGhIjKlMnOp'
    expect(snapshot(live, 'human', date)).not.toHaveProperty('replay')
    expect(snapshot(live, 'human', date)).not.toHaveProperty('heist')
  })
})
describe('replay access', () => {
  it('serves an unguessable id read-only, and every wrong or expired id looks identical', async () => {
    const { store } = memory()
    const service = new Workshop(new Checkpoints(store), 80, DEFAULT_FEATURES, quiet())
    await service.start()
    try {
      const player = client(service, 'rp')
      player.send({ type: 'JOIN_ROOM', mode: 'quick' })
      const room = inner(service).rooms.get(player.session()!.code)!
      const finished = finishedMatch(21)
      Object.assign(room.match, finished)
      room.match.replayId = 'Qm9ZeW1ldGhvZEFi'
      expect(REPLAY_ID.test(room.match.replayId)).toBe(true)
      const record = (await service.replay('Qm9ZeW1ldGhvZEFi', 'viewer')) as ReplayRecord
      expect(record.id).toBe('Qm9ZeW1ldGhvZEFi')
      expect(JSON.stringify(record)).not.toContain(finished.seed)
      for (const bad of ['short', 'Qm9ZeW1ldGhvZEFj', 'Qm9ZeW1ldGhvZEF!', '../../etc/passwd', 'Qm9ZeW1ldGhvZEFiX']) expect(await service.replay(bad, 'viewer')).toBeUndefined()
      // A stored record is served from Blobs, and an expired one is refused.
      const stored = buildReplay(finished, 'StoredReplay0001', Date.now())
      await store.setJSON('replay/StoredReplay0001', stored)
      expect((await service.replay('StoredReplay0001', 'viewer'))?.id).toBe('StoredReplay0001')
      await store.setJSON('replay/ExpiredReplay001', { ...buildReplay(finished, 'ExpiredReplay001', Date.now() - REPLAY_TTL - 1000) })
      expect(await service.replay('ExpiredReplay001', 'viewer')).toBeUndefined()
      await store.setJSON('replay/ForgedReplay0001', { schema: 2, id: 'SomeOtherId000001', players: [], timeline: [], winners: [] })
      expect(await service.replay('ForgedReplay0001', 'viewer')).toBeUndefined()
      for (let i = 0; i < 100; i++) await service.replay('x', 'hammer')
      for (let i = 0; i < 100; i++) await service.replay('Qm9ZeW1ldGhvZEFi', 'hammer')
      expect(await service.replay('Qm9ZeW1ldGhvZEFi', 'hammer')).toBeUndefined() // rate limited per address
    } finally { await service.shutdown() }
    const off = new Workshop(undefined, 80, { ...DEFAULT_FEATURES, replay: false }, quiet())
    await off.start()
    try { expect(await off.replay('Qm9ZeW1ldGhvZEFi', 'v')).toBeUndefined() } finally { await off.shutdown() }
  })
})
