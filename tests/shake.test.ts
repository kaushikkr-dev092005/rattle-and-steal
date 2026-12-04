import { describe, expect, it } from 'vitest'
import { AcousticsSchema, CONFUSABLE, MATERIALS, SignatureSchema, coerceAcoustics } from '../shared/acoustics.ts'
import { DEFAULT_FEATURES, NO_FEATURES, readFeatures, sanitizeFeatures } from '../shared/features.ts'
import type { SendMessage, ServerMessage } from '../shared/protocol.ts'
import { ClientSchema } from '../shared/client-schema.ts'
import { acousticSignature, ACOUSTIC_NOISE, catalog } from '../server/game/catalog.ts'
import { Workshop } from '../server/rooms/workshop.ts'
import { hapticPattern, impactCount, MAX_IMPACTS, MAX_VOICES, planRattle } from '../src/audio/rattle.ts'
import { normalizeIntensity, ShakeDetector, SHAKE_FLOOR, SHAKE_WINDOW_MS } from '../src/game/shakeDetector.ts'

const sig = (material: typeof MATERIALS[number], extra: Partial<{ massClass: 'light' | 'medium' | 'heavy'; hollowness: number; pieces: number; seed: number }> = {}) =>
  ({ material, massClass: 'medium' as const, hollowness: .3, pieces: 3, seed: 1234, ...extra })
const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length

describe('gift acoustics data', () => {
  it('gives every catalog gift a valid acoustics description and shares materials between gifts', () => {
    expect(catalog).toHaveLength(12)
    for (const entry of catalog) expect(AcousticsSchema.safeParse(entry.acoustics).success, entry.treasure.name).toBe(true)
    const counts = new Map<string, number>()
    for (const entry of catalog) counts.set(entry.acoustics.material, (counts.get(entry.acoustics.material) ?? 0) + 1)
    expect([...counts.values()].filter(count => count >= 2).length).toBeGreaterThanOrEqual(2)
    expect(counts.get('metal')).toBeGreaterThanOrEqual(3)
    expect(counts.get('glass')).toBeGreaterThanOrEqual(3)
  })
  it('coerces untrusted descriptions and rejects unusable ones', () => {
    expect(coerceAcoustics({ material: 'glass', massClass: 'heavy', hollowness: 9, pieces: 99 })).toEqual({ material: 'glass', massClass: 'heavy', hollowness: 1, pieces: 8 })
    expect(coerceAcoustics({ material: 'plasma', massClass: 'heavy', hollowness: .5, pieces: 2 })).toBeUndefined()
    expect(coerceAcoustics({ material: 'glass', massClass: 'heavy', hollowness: Infinity, pieces: 2 })).toBeUndefined()
    expect(coerceAcoustics('glass')).toBeUndefined()
  })
})
describe('acoustic signature derivation', () => {
  const truth = catalog[1].acoustics
  it('is deterministic for the same match, gift and sequence', () => {
    expect(acousticSignature('seed', '1-0', 4, truth)).toEqual(acousticSignature('seed', '1-0', 4, truth))
    expect(acousticSignature('seed', '1-0', 4, truth)).not.toEqual(acousticSignature('other', '1-0', 4, truth))
    expect(SignatureSchema.safeParse(acousticSignature('seed', '1-0', 4, truth)).success).toBe(true)
  })
  it('keeps a parcel\'s noise fixed across shakes, so repeated shaking cannot average it away', () => {
    const [a, b] = [acousticSignature('seed', '1-2', 0, truth), acousticSignature('seed', '1-2', 99, truth)]
    expect({ ...a, seed: 0 }).toEqual({ ...b, seed: 0 })
    expect(a.seed).not.toBe(b.seed)
  })
  it('is informative but not decisive: bounded noise, substitutions only among confusable materials', () => {
    const trials = Array.from({ length: 2000 }, (_, i) => acousticSignature('match-' + i, '1-0', 0, truth))
    const same = trials.filter(s => s.material === truth.material).length / trials.length
    expect(same).toBeGreaterThan(1 - ACOUSTIC_NOISE.material - .04)
    expect(same).toBeLessThan(1 - ACOUSTIC_NOISE.material + .04)
    for (const s of trials) {
      if (s.material !== truth.material) expect(CONFUSABLE[truth.material]).toContain(s.material)
      expect(Math.abs(s.hollowness - truth.hollowness)).toBeLessThanOrEqual(ACOUSTIC_NOISE.hollowness / 2 + .01)
      expect(Math.abs(s.pieces - truth.pieces)).toBeLessThanOrEqual(1)
      expect(s.pieces).toBeGreaterThanOrEqual(1)
    }
  })
})
describe('shake detection', () => {
  it('normalizes intensity to 0-1 and ignores ordinary hand movement', () => {
    expect(normalizeIntensity(0)).toBe(0)
    expect(normalizeIntensity(SHAKE_FLOOR - .1)).toBe(0)
    expect(normalizeIntensity(NaN)).toBe(0)
    expect(normalizeIntensity(SHAKE_FLOOR)).toBeGreaterThan(0)
    expect(normalizeIntensity(1e6)).toBe(1)
    const steps = [8, 12, 16, 20, 25, 30].map(value => normalizeIntensity(value))
    expect([...steps].sort((a, b) => a - b)).toEqual(steps)
    expect(Math.min(...steps)).toBeGreaterThanOrEqual(0)
  })
  it('sends at most 10 intents per second even for a violent 60 Hz shake', () => {
    const detector = new ShakeDetector()
    let sent = 0
    for (let t = 0; t < 1000; t += 16.7) if (detector.push(t, { x: 25 * Math.sin(t / 20), y: 10, z: 5 }, null) !== undefined) sent++
    expect(sent).toBeGreaterThan(4)
    expect(sent).toBeLessThanOrEqual(1000 / SHAKE_WINDOW_MS)
    expect(1000 / SHAKE_WINDOW_MS).toBeLessThanOrEqual(10)
  })
  it('high-passes accelerationIncludingGravity so a resting phone is silent and a shaken one is not', () => {
    const resting = new ShakeDetector()
    for (let t = 0; t < 2000; t += 16) expect(resting.push(t, null, { x: 0, y: 0, z: 9.81 })).toBeUndefined()
    const shaken = new ShakeDetector()
    const results: number[] = []
    for (let t = 0; t < 2000; t += 16) {
      const swing = 22 * Math.sin(t / 25)
      const value = shaken.push(t, { x: null, y: null, z: null }, { x: swing, y: 0, z: 9.81 })
      if (value !== undefined) results.push(value)
    }
    expect(results.length).toBeGreaterThan(3)
    expect(results.every(value => value > 0 && value <= 1)).toBe(true)
  })
})
describe('procedural rattle planning', () => {
  it('is deterministic for a seed and varies with it', () => {
    expect(planRattle(sig('glass'), .7)).toEqual(planRattle(sig('glass'), .7))
    expect(planRattle(sig('glass'), .7)).not.toEqual(planRattle(sig('glass', { seed: 99 }), .7))
  })
  it('makes glass high and long, wood low and short, metal bright, plush near silent', () => {
    const plan = (material: typeof MATERIALS[number]) => planRattle(sig(material, { seed: 5 }), .8)
    const fundamental = (material: typeof MATERIALS[number]) => mean(plan(material).impacts.map(i => i.modes[0].hz))
    expect(fundamental('glass')).toBeGreaterThan(fundamental('wood') * 3)
    expect(fundamental('metal')).toBeGreaterThan(fundamental('wood') * 2)
    expect(plan('glass').duration).toBeGreaterThan(plan('wood').duration * 3)
    const highest = (material: typeof MATERIALS[number]) => Math.max(...plan(material).impacts.flatMap(i => i.modes.map(m => m.hz)))
    expect(highest('metal')).toBeGreaterThan(highest('wood') * 4)
    const loudest = (material: typeof MATERIALS[number]) => Math.max(...plan(material).impacts.flatMap(i => [...i.modes.map(m => m.gain), i.noise?.gain ?? 0]))
    expect(loudest('plush')).toBeLessThan(loudest('wood') / 3)
    expect(plan('paper').impacts.every(i => i.modes.length === 0 && i.noise)).toBe(true)
    const first = plan('glass').impacts[0].modes
    const ratios = first.slice(1, 4).map(m => m.hz / first[0].hz)
    expect(ratios.every(ratio => Math.abs(ratio - Math.round(ratio)) > .15)).toBe(true) // inharmonic partials
  })
  it('lets heavier objects ring lower and hollow ones add a low body resonance', () => {
    const light = planRattle(sig('wood', { massClass: 'light', seed: 3 }), .8).impacts[0].modes[0].hz
    const heavy = planRattle(sig('wood', { massClass: 'heavy', seed: 3 }), .8).impacts[0].modes[0].hz
    expect(light).toBeGreaterThan(heavy * 1.5)
    const solid = planRattle(sig('metal', { hollowness: .1, seed: 3 }), .8).impacts[0].modes.length
    const hollow = planRattle(sig('metal', { hollowness: .9, seed: 3 }), .8).impacts[0].modes.length
    expect(hollow).toBe(solid + 1)
  })
  it('scales impact count with pieces and intensity and maps intensity to gain and brightness', () => {
    expect(planRattle(sig('metal', { pieces: 8 }), 1).impacts.length).toBeGreaterThan(planRattle(sig('metal', { pieces: 2 }), 1).impacts.length)
    expect(planRattle(sig('metal', { pieces: 6 }), 1).impacts.length).toBeGreaterThan(planRattle(sig('metal', { pieces: 6 }), .1).impacts.length)
    expect(planRattle(sig('metal'), .9).peak).toBeGreaterThan(planRattle(sig('metal'), .15).peak)
    expect(planRattle(sig('metal'), .9).impacts[0].bright).toBeGreaterThan(planRattle(sig('metal'), .15).impacts[0].bright)
    expect(impactCount(8, 1)).toBeLessThanOrEqual(MAX_IMPACTS)
  })
  it('caps polyphony and never emits non-finite values, even for hostile input', () => {
    for (const material of MATERIALS) for (const intensity of [-5, 0, .5, 1, 9, NaN]) {
      const plan = planRattle(sig(material, { pieces: 8, hollowness: 1 }), intensity)
      const voices = plan.impacts.reduce((n, i) => n + i.modes.length + (i.noise ? 1 : 0), 0)
      expect(voices).toBeLessThanOrEqual(MAX_VOICES)
      expect(plan.impacts.length).toBeGreaterThan(0)
      expect(JSON.stringify(plan)).not.toMatch(/null|NaN|Infinity/)
    }
  })
  it('turns a plan into a bounded vibration pattern that alternates pulse and pause', () => {
    const pattern = hapticPattern(planRattle(sig('metal', { pieces: 8 }), 1))
    expect(pattern.length % 2).toBe(1)
    expect(pattern.length).toBeLessThanOrEqual(15)
    expect(pattern.every(n => Number.isInteger(n) && n > 0)).toBe(true)
    expect(pattern.reduce((a, b) => a + b, 0)).toBeLessThan(800)
  })
})
describe('feature flags', () => {
  it('reads FEATURE_* variables and defaults unknown values to the default', () => {
    expect(readFeatures({})).toEqual(DEFAULT_FEATURES)
    expect(readFeatures({ FEATURE_PHONE_SHAKE: '0' }).phoneShake).toBe(false)
    expect(readFeatures({ FEATURE_ACOUSTICS: 'off', FEATURE_PHONE_SHAKE: 'yes' })).toEqual({ ...DEFAULT_FEATURES, acoustics: false })
    expect(readFeatures({ FEATURE_ACOUSTICS: 'banana' }).acoustics).toBe(true)
    expect(sanitizeFeatures(undefined)).toEqual(NO_FEATURES)
    expect(sanitizeFeatures({ acoustics: 'yes', phoneShake: true })).toEqual({ ...NO_FEATURES, phoneShake: true })
  })
})

function transport(service: Workshop, address: string) {
  const received: ServerMessage[] = []
  let nextId = 1
  const socket = service.attach({ send: raw => received.push(JSON.parse(raw)), close: () => {} }, address, '')
  socket.open()
  return {
    received,
    send: (message: SendMessage) => socket.message(JSON.stringify({ v: 1, id: String(nextId++), ...message })),
    session: () => received.find(m => m.type === 'SESSION') as Extract<ServerMessage, { type: 'SESSION' }> | undefined,
    room: () => (received.filter(m => m.type === 'ROOM_STATE').at(-1) as Extract<ServerMessage, { type: 'ROOM_STATE' }> | undefined)?.room,
    cues: () => received.filter((m): m is Extract<ServerMessage, { type: 'GIFT_SOUND_CUE' }> => m.type === 'GIFT_SOUND_CUE'),
  }
}
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
// A private table starts with the host and guest plus two bots, and any of the four may act first.
// Retry with fresh tables until a human holds the first turn, so the tests exercise a human shaking.
async function table(service: Workshop) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const host = transport(service, 'a-host-' + attempt)
    host.send({ type: 'JOIN_ROOM', mode: 'private', name: 'Host' })
    const guest = transport(service, 'a-guest-' + attempt)
    guest.send({ type: 'JOIN_ROOM', mode: 'private', code: host.session()!.code, name: 'Guest' })
    await wait(5)
    host.send({ type: 'PLAYER_READY' })
    const actor = [host, guest].find(p => p.session()!.player === host.room()!.actor)
    if (actor) return { host, guest, actor, other: actor === host ? guest : host }
  }
  throw new Error('No human ever received the first turn')
}
describe('shake intent on the server', () => {
  it('sends the acoustic cue only to the shaking seat and never leaks it into room state', async () => {
    const service = new Workshop(undefined, 80, DEFAULT_FEATURES)
    await service.start()
    try {
      const { actor, other, host, guest } = await table(service)
      const room = actor.room()!
      other.send({ type: 'SHAKE_GIFT', step: room.step, gift: room.gifts[0].id, intensity: .8, pan: 0 })
      expect(other.cues()).toHaveLength(0)
      actor.send({ type: 'SHAKE_GIFT', step: room.step, gift: room.gifts[0].id, intensity: .8, pan: 0, seq: 3 })
      expect(actor.cues()).toHaveLength(1)
      const cue = actor.cues()[0].cue
      expect(SignatureSchema.safeParse(cue.acoustic).success).toBe(true)
      expect(cue.intensity).toBe(.8)
      expect(other.cues()).toHaveLength(0)
      for (const client of [host, guest]) {
        const traffic = client.received.filter(m => m.type === 'ROOM_STATE' || m.type === 'BATTLE_STATE')
        expect(traffic.length).toBeGreaterThan(0)
        expect(JSON.stringify(traffic)).not.toMatch(/acoustic|hollowness|massClass|"material"/)
      }
    } finally { await service.shutdown() }
  })
  it('drops shakes that arrive faster than the server limit, and keeps legacy clients working without seq', async () => {
    const service = new Workshop(undefined, 80, DEFAULT_FEATURES)
    await service.start()
    try {
      const { actor } = await table(service)
      const room = actor.room()!
      const gift = room.gifts[0].id
      for (let i = 0; i < 6; i++) actor.send({ type: 'SHAKE_GIFT', step: room.step, gift, intensity: .5, pan: 0 })
      expect(actor.cues()).toHaveLength(1)
      await wait(130)
      actor.send({ type: 'SHAKE_GIFT', step: room.step, gift, intensity: .5, pan: 0 })
      expect(actor.cues()).toHaveLength(2)
    } finally { await service.shutdown() }
  })
  it('rejects malformed shake intents', () => {
    const base = { v: 1, id: 'x', type: 'SHAKE_GIFT', step: 1, gift: '1-0', pan: 0 }
    expect(ClientSchema.safeParse({ ...base, intensity: .5, seq: 4 }).success).toBe(true)
    for (const bad of [{ intensity: 1.5 }, { intensity: -1 }, { intensity: NaN }, { intensity: '0.5' }, { intensity: .5, seq: -1 }, { intensity: .5, seq: 1.5 }, { intensity: .5, extra: 1 }]) {
      expect(ClientSchema.safeParse({ ...base, ...bad }).success, JSON.stringify(bad)).toBe(false)
    }
  })
  it('omits the acoustic signature when the acoustics flag is off and advertises flags in READY', async () => {
    const service = new Workshop(undefined, 80, { ...DEFAULT_FEATURES, acoustics: false })
    await service.start()
    try {
      const { actor } = await table(service)
      const room = actor.room()!
      actor.send({ type: 'SHAKE_GIFT', step: room.step, gift: room.gifts[0].id, intensity: .8, pan: 0 })
      expect(actor.cues()).toHaveLength(1)
      expect(actor.cues()[0].cue.acoustic).toBeUndefined()
      expect(actor.cues()[0].cue.hits.length).toBeGreaterThan(0)
      expect((actor.received.find(m => m.type === 'READY') as { features?: unknown }).features).toEqual({ ...DEFAULT_FEATURES, acoustics: false, themePacks: false })
    } finally { await service.shutdown() }
  })
})
