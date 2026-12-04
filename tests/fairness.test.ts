import { describe, expect, it } from 'vitest'
import { clockSample, compensation, estimateClock, MIN_SYNC_SAMPLES, type ClockSample } from '../shared/clock.ts'
import { ClientSchema } from '../shared/client-schema.ts'
import { markerAt, markerPos, markerTime, SPEED_MAX, SPEED_MIN } from '../shared/marker.ts'
import { BEAT_MS } from '../shared/protocol.ts'
import { FAIR_DEFAULT, createBattle, pullFair, type FairConfig } from '../server/battles/timing.ts'
import { advance, applyMove, createMatch, publicPlayers, snapshot, startMatch, type Context, type Match } from '../server/game/match.ts'

function prng(seed: number) {
  let a = seed >>> 0
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}
const normal = (random: () => number) => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random())
const queue = (random: () => number, mean: number) => -Math.log(1 - random()) * mean
const date = 1765000000000

describe('clock estimation', () => {
  it('uses the lowest-round-trip samples, so one slow sample cannot move the offset', () => {
    const samples: ClockSample[] = [...Array(8)].map((_, i) => clockSample(1000 + i * 100, 1000 + i * 100 + 50 + 4000, 1000 + i * 100 + 100))
    samples.push(clockSample(3000, 3000 + 400 + 4000, 3000 + 800)) // a queued, asymmetric outlier
    const estimate = estimateClock(samples)!
    expect(estimate.offset).toBeCloseTo(4000, 0)
    expect(estimate.rtt).toBe(100)
    expect(estimate.jitter).toBeGreaterThan(0)
    expect(estimate.samples).toBe(9)
    expect(estimateClock(samples.slice(0, 2))).toBeUndefined()
    expect(estimateClock([{ rtt: NaN, offset: 1 }, ...samples.slice(0, 2)])).toBeUndefined()
    expect(MIN_SYNC_SAMPLES).toBeGreaterThanOrEqual(8)
    expect(compensation(500, 150)).toBe(150)
    expect(compensation(100, 150)).toBe(50)
    expect(compensation(-5, 150)).toBe(0)
  })
  it('recovers the true offset within a few milliseconds for a distant, jittery connection', () => {
    const random = prng(7)
    const errors: number[] = []
    for (let trial = 0; trial < 300; trial++) {
      const trueOffset = (random() - .5) * 8000
      const samples: ClockSample[] = []
      for (let i = 0; i < 9; i++) {
        const t0 = 100000 + i * 130
        const up = 125 + queue(random, 10), down = 125 + queue(random, 10)
        samples.push(clockSample(t0, t0 + up + trueOffset, t0 + up + down))
      }
      errors.push(Math.abs(estimateClock(samples)!.offset - trueOffset))
    }
    errors.sort((a, b) => a - b)
    expect(errors[Math.floor(errors.length * .5)]).toBeLessThan(8)
    expect(errors[Math.floor(errors.length * .95)]).toBeLessThan(25)
  })
})
describe('the marker is a pure function of server time', () => {
  it('moves monotonically within each beat, reaches the end of the beat, and inverts exactly', () => {
    for (const speed of [SPEED_MIN, 1, SPEED_MAX]) {
      let last = -1
      for (let u = 0; u <= 1; u += .05) { const pos = markerPos(u, speed); expect(pos).toBeGreaterThanOrEqual(last); last = pos }
      expect(markerPos(1, speed)).toBe(1)
      expect(markerTime(markerPos(.37, speed), speed)).toBeCloseTo(.37, 9)
    }
    expect(markerAt(BEAT_MS * 2.5, [1, 1, 1.2, 1])).toEqual({ beat: 2, u: .5, pos: .5 ** 1.2 })
    expect(markerAt(BEAT_MS * 2.5).pos).toBe(.5)
  })
  it('is seeded per battle, public, and absent when the fair mode is off', () => {
    const rand = prng(3)
    const fair = createBattle('1-0', 'a', 'b', date, rand, FAIR_DEFAULT)
    const plain = createBattle('1-0', 'a', 'b', date, rand)
    expect(fair.speeds).toHaveLength(4)
    expect(fair.speeds!.every(speed => speed >= SPEED_MIN && speed <= SPEED_MAX)).toBe(true)
    expect(plain.speeds).toBeUndefined()
    expect(plain.grace).toBeUndefined()
    const again = createBattle('1-0', 'a', 'b', date, prng(5), FAIR_DEFAULT)
    expect(createBattle('1-0', 'a', 'b', date, prng(5), FAIR_DEFAULT).speeds).toEqual(again.speeds)
  })
})
describe('press verification', () => {
  const fresh = () => createBattle('1-0', 'a', 'b', date, prng(11), FAIR_DEFAULT)
  const aim = (battle: ReturnType<typeof fresh>, beat: number) => battle.start + BEAT_MS * (beat + markerTime(battle.targets[beat], battle.speeds![beat]))
  it('accepts a plausible claim and recomputes the marker itself instead of trusting the client', () => {
    const battle = fresh()
    const at = aim(battle, 0)
    const verdict = pullFair(battle, 'a', at, at + 12, 24)
    expect(verdict).toMatchObject({ ok: true, age: 12 })
    expect(battle.pulls.a[0]).toBeGreaterThan(.95) // dead centre of the gold zone
    const miss = fresh()
    const late = miss.start + BEAT_MS * (0 + markerTime(Math.min(.98, miss.targets[0] + .25), miss.speeds![0]))
    pullFair(miss, 'a', late, late + 12, 24)
    expect(miss.pulls.a[0]).toBeLessThan(battle.pulls.a[0])
  })
  it('rejects forged, stale, future, duplicate, rapid, early and non-finite timestamps', () => {
    const received = (b: ReturnType<typeof fresh>) => b.start + 500
    const cases: Array<[string, (b: ReturnType<typeof fresh>) => ReturnType<typeof pullFair>]> = [
      ['future', b => pullFair(b, 'a', received(b) + 200, received(b), 250)],
      ['stale', b => pullFair(b, 'a', received(b) - 400, received(b), 250)],
      ['stale', b => pullFair(b, 'a', received(b) - 140, received(b), 20)], // a 20 ms player cannot claim 140 ms of lag
      ['stale', b => pullFair(b, 'a', received(b) - 176, received(b), 900)], // nobody gets more than maxComp + slack
      ['range', b => pullFair(b, 'a', b.start - 10, b.start + 5, 20)],
      ['bad-timestamp', b => pullFair(b, 'a', NaN, received(b), 20)],
      ['bad-timestamp', b => pullFair(b, 'a', Infinity, received(b), 20)],
      ['not-a-fighter', b => pullFair(b, 'mallory', received(b), received(b), 20)],
      ['late', b => pullFair(b, 'a', b.end, b.end + 400, 250)],
    ]
    for (const [why, run] of cases) {
      const battle = fresh()
      const before = JSON.stringify(battle)
      const verdict = run(battle)
      expect(verdict.ok, why).toBe(false)
      expect(!verdict.ok && verdict.why, why).toBe(why)
      expect(JSON.stringify(battle), 'a rejected press must not change the battle').toBe(before)
    }
    expect(pullFair(fresh(), 'a', received(fresh()) - 175, received(fresh()), 900).ok).toBe(true) // exactly at the cap
    expect(pullFair(fresh(), 'a', received(fresh()) - 140, received(fresh()), 250).ok).toBe(true) // fine for a connection that explains it
    const battle = fresh()
    const t = aim(battle, 1)
    expect(pullFair(battle, 'a', t, t + 5, 20).ok).toBe(true)
    expect(pullFair(battle, 'a', t, t + 5, 20)).toMatchObject({ ok: false, why: 'rapid' }) // replay of the same stamp
    expect(pullFair(battle, 'a', t + 60, t + 70, 20)).toMatchObject({ ok: false, why: 'rapid' }) // rapid fire
    expect(pullFair(battle, 'a', t + 200, t + 210, 20)).toMatchObject({ ok: false, why: 'duplicate' }) // second press in the same beat
    expect(pullFair(battle, 'b', t + 5, t + 8, 20).ok).toBe(true) // the opponent is unaffected
    expect(ClientSchema.safeParse({ v: 1, id: 'x', type: 'BATTLE_INPUT', step: 1, ts: NaN }).success).toBe(false)
    expect(ClientSchema.safeParse({ v: 1, id: 'x', type: 'BATTLE_INPUT', step: 1, ts: '5' }).success).toBe(false)
    expect(ClientSchema.safeParse({ v: 1, id: 'x', type: 'BATTLE_INPUT', step: 1 }).success).toBe(true)
  })
})

function arena(seed: number, fair: boolean, attackerId: 'A' | 'B') {
  const match = createMatch('FAIR1', 'private', seed)
  const defenderId = attackerId === 'A' ? 'B' : 'A'
  match.players.push({ id: 'A', name: 'Delhi', connected: true, steals: 0 }, { id: 'B', name: 'Frankfurt', connected: true, steals: 0 })
  startMatch(match, date)
  match.phase = 'turn'
  match.actor = attackerId
  match.deadline = date + 60_000
  match.gifts[0].owner = defenderId
  const ctx: Context | undefined = fair ? { fair: FAIR_DEFAULT } : undefined
  applyMove(match, attackerId, { type: 'REQUEST_STEAL', gift: match.gifts[0].id, step: match.step }, date + 1000, 0, ctx)
  return { match, ctx, defenderId }
}
type Profile = { oneWay: number; queueMean: number }
// Two humans with the same reaction-time distribution (50 ms standard deviation around the marker) on very different links.
function duel(trials: number, fair: boolean, near: Profile, far: Profile, seed: number) {
  const random = prng(seed)
  let nearWins = 0, rejected = 0, presses = 0
  for (let trial = 0; trial < trials; trial++) {
    const attackerId = random() < .5 ? 'A' : 'B'
    const { match, ctx, defenderId } = arena(1000 + trial, fair, attackerId)
    const battle = match.battle!
    const profiles = { A: near, B: far }
    const events: Array<{ id: 'A' | 'B'; received: number; claimed: number; latency: number }> = []
    for (const id of ['A', 'B'] as const) {
      const link = profiles[id]
      // clock-sync error of this connection, from a real simulated ping-pong burst
      const trueOffset = (random() - .5) * 6000
      const samples = [...Array(9)].map((_, i) => {
        const t0 = 1e5 + i * 130, up = link.oneWay + queue(random, link.queueMean), down = link.oneWay + queue(random, link.queueMean)
        return clockSample(t0, t0 + up + trueOffset, t0 + up + down)
      })
      const error = estimateClock(samples)!.offset - trueOffset
      const serverRtt = 2 * link.oneWay + queue(random, link.queueMean) + queue(random, link.queueMean)
      for (let beat = 0; beat < 4; beat++) {
        const aimed = battle.start + BEAT_MS * (beat + markerTime(battle.targets[beat], battle.speeds?.[beat])) + normal(random) * 50
        const claimed = aimed // the player pressed when the (synced) marker looked right
        const up = link.oneWay + queue(random, link.queueMean)
        events.push({ id, claimed, received: aimed - error + up, latency: serverRtt / 2 })
      }
    }
    events.sort((a, b) => a.received - b.received)
    for (const event of events) {
      presses++
      const result = applyMove(match, event.id, { type: 'BATTLE_INPUT', step: match.step, ...(fair && { ts: event.claimed }) }, event.received, event.latency, ctx)
      if (result.error) rejected++
    }
    advance(match, battle.end + (battle.grace ?? 0) + 1)
    const winner = match.gifts[0].owner
    if (winner === 'A') nearWins++
    expect(winner === defenderId || winner === attackerId).toBe(true)
  }
  return { rate: nearWins / trials, rejected: rejected / presses }
}
describe('latency fairness', () => {
  const delhi = { oneWay: 10, queueMean: 2 }
  const frankfurt = { oneWay: 125, queueMean: 8 }
  it('gives a 20 ms player and a 250 ms player the same chance over 2,000 duels', () => {
    const result = duel(2000, true, delhi, frankfurt, 42)
    console.info('fair: Delhi win rate', result.rate, 'refused presses', result.rejected)
    expect(result.rate).toBeGreaterThan(.45)
    expect(result.rate).toBeLessThan(.55)
    expect(result.rejected).toBeLessThan(.12) // beats where both presses land count too, so this only bounds wrongly refused presses
  })
  it('would be visibly unfair without compensation, which proves the harness can detect bias', () => {
    const result = duel(2000, false, delhi, frankfurt, 42)
    console.info('uncompensated: Delhi win rate', result.rate)
    expect(result.rate).toBeGreaterThan(.58)
  })
  it('keeps the symmetric case balanced', () => {
    const result = duel(1000, true, delhi, { ...delhi }, 9)
    expect(result.rate).toBeGreaterThan(.45)
    expect(result.rate).toBeLessThan(.55)
  })
})
describe('fair battle lifecycle', () => {
  it('waits for slow presses claimed before the end, then settles, and records both timestamps', () => {
    const { match, ctx } = arena(77, true, 'A')
    const battle = match.battle!
    expect(match.deadline).toBe(battle.end + battle.grace!)
    const claimed = battle.end - 20
    const slow = applyMove(match, 'A', { type: 'BATTLE_INPUT', step: match.step, ts: claimed }, claimed + 140, 140, ctx)
    expect(slow.changed).toBe(true)
    advance(match, battle.end + 1)
    expect(match.phase).toBe('battle') // still inside the grace window
    advance(match, battle.end + battle.grace!)
    expect(match.phase).toBe('replacement')
    const tape = match.tape!
    expect(tape).toHaveLength(1)
    expect(tape[0]).toMatchObject({ k: 'press', p: 'A', claimed, received: claimed + 140, ok: true })
  })
  it('logs rejections, ignores duplicates and keeps unrelated state unchanged', () => {
    const { match, ctx } = arena(78, true, 'B')
    const battle = match.battle!
    const t = battle.start + 100
    expect(applyMove(match, 'B', { type: 'BATTLE_INPUT', step: match.step, ts: t + 400 }, t, 20, ctx).error).toBeTruthy()
    expect(match.tape![0]).toMatchObject({ ok: false, why: 'future', claimed: t + 400, received: t })
    expect(match.battle!.pulls.B).toEqual([])
    const snap = snapshot(match, 'A', t)
    expect(snap.battle?.speeds).toEqual(battle.speeds)
    expect(JSON.stringify(snap)).not.toMatch(/tape|claimed|pulls/)
  })
  it('falls back to the legacy judgement for clients that send no timestamp, and when the flag is off', () => {
    const { match, ctx } = arena(79, true, 'A')
    const battle = match.battle!
    const when = battle.start + BEAT_MS * (battle.targets[0])
    expect(applyMove(match, 'A', { type: 'BATTLE_INPUT', step: match.step }, when, 0, ctx).changed).toBe(true)
    expect(match.tape).toBeUndefined()
    const off = arena(80, false, 'A')
    expect(off.match.battle!.speeds).toBeUndefined()
    expect(off.match.battle!.grace).toBeUndefined()
    expect(off.match.deadline).toBe(off.match.battle!.end)
    const noOp = applyMove(off.match, 'A', { type: 'BATTLE_INPUT', step: off.match.step, ts: off.match.battle!.start + 500 }, off.match.battle!.start + 500, 0, undefined)
    expect(noOp.changed).toBe(true) // ts ignored, judged by receive time as before
    expect(publicPlayers(off.match).length).toBe(4)
  })
})
