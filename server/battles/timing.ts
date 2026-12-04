import { BEAT_MS, BATTLE_MS, type BattleView } from '../../shared/protocol.ts'
import { markerAt, SPEED_MAX, SPEED_MIN } from '../../shared/marker.ts'

export const TICK_MS = 40
export const PICKUP_MS = 650
// Latency-fair mode. A press carries the sender's estimate of server time. The server accepts it only when the claimed age
// is plausible for that connection, so a distant player is compensated up to maxCompMs and a forger gains nothing.
export type FairConfig = { maxCompMs: number; slackMs: number; futureMs: number; minGapMs: number }
export const FAIR_DEFAULT: FairConfig = { maxCompMs: 150, slackMs: 25, futureMs: 25, minGapMs: 120 }
type Pulls = Record<string, number[]>
export type Battle = BattleView & { pulls: Pulls; botTimes: Pulls; grace?: number; last?: Record<string, number> }
export type PressVerdict = { ok: true; age: number; at: number } | { ok: false; why: string }

export function createBattle(gift: string, attacker: string, defender: string, now: number, random: () => number, fair?: FairConfig): Battle {
  const start = now + PICKUP_MS
  const battle: Battle = {
    gift, attacker, defender, start, end: start + BATTLE_MS, tension: 0,
    targets: Array.from({ length: BATTLE_MS / BEAT_MS }, () => .31 + random() * .38),
    pulls: { [attacker]: [], [defender]: [] }, botTimes: {},
  }
  if (fair) {
    // Seeded speed pattern: the same pattern is public so browsers can draw the marker ahead of the server's updates.
    battle.speeds = battle.targets.map(() => Math.round((SPEED_MIN + random() * (SPEED_MAX - SPEED_MIN)) * 1000) / 1000)
    // Presses claimed before the end may arrive after it, so the server waits long enough for the slowest compensated player.
    battle.grace = fair.maxCompMs + fair.slackMs
  }
  return battle
}
function register(battle: Battle, player: string, at: number): 'ok' | 'range' | 'beat' {
  const elapsed = at - battle.start
  if (!Object.hasOwn(battle.pulls, player) || elapsed < 0 || elapsed >= BATTLE_MS) return 'range'
  const { beat, pos } = markerAt(elapsed, battle.speeds)
  const pulses = battle.pulls[player]
  if (pulses[beat] != null) return 'beat'
  const distance = Math.abs(pos - battle.targets[beat])
  pulses[beat] = .07 + .93 * Math.max(0, 1 - distance / .29) ** 1.6
  return 'ok'
}
// Legacy path: judged by receive time minus a bounded one-way latency estimate made by the server.
export function pull(battle: Battle, player: string, received: number, latency = 0) {
  const timing = received - Math.min(85, Math.max(0, latency))
  if (!Object.hasOwn(battle.pulls, player) || timing < battle.start || timing >= battle.end || received >= battle.end) return false
  return register(battle, player, timing) === 'ok'
}
// Fair path: judged by the claimed server timestamp, after the server checks the claim against what this connection can explain.
export function pullFair(battle: Battle, player: string, claimed: number, received: number, rttMs: number, config: FairConfig = FAIR_DEFAULT): PressVerdict {
  if (!Number.isFinite(claimed) || !Number.isFinite(received)) return { ok: false, why: 'bad-timestamp' }
  if (!Object.hasOwn(battle.pulls, player)) return { ok: false, why: 'not-a-fighter' }
  if (received >= battle.end + (battle.grace ?? 0)) return { ok: false, why: 'late' }
  const allowed = Math.min(config.maxCompMs, Math.max(0, rttMs) / 2 + config.slackMs) + config.slackMs
  const age = received - claimed
  if (age < -config.futureMs) return { ok: false, why: 'future' }
  if (age > allowed) return { ok: false, why: 'stale' }
  const at = Math.min(claimed, received) // a claim a few ms ahead of the server clock is clock-estimate error, so it counts as now
  const previous = battle.last?.[player]
  if (previous !== undefined && at - previous < config.minGapMs) return { ok: false, why: 'rapid' }
  const outcome = register(battle, player, at)
  if (outcome !== 'ok') return { ok: false, why: outcome === 'beat' ? 'duplicate' : 'range' }
  ;(battle.last ??= {})[player] = at
  return { ok: true, age, at }
}
export function strength(battle: Battle, id: string) {
  return battle.pulls[id].reduce((total, force) => total + (force ?? 0), 0)
}
export function updateTension(battle: Battle) {
  battle.tension = (strength(battle, battle.attacker) - strength(battle, battle.defender)) / battle.targets.length
}
export function publicBattle(battle: Battle): BattleView {
  const { gift, attacker, defender, start, end, targets, tension, speeds } = battle
  return { gift, attacker, defender, start, end, targets: [...targets], tension, ...(speeds && { speeds: [...speeds] }) }
}
