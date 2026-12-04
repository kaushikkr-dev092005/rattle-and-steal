import { BEAT_MS, BATTLE_MS, type BattleView } from '../../shared/protocol.ts'

export const TICK_MS = 40
export const PICKUP_MS = 650
type Pulls = Record<string, number[]>
export type Battle = BattleView & { pulls: Pulls; botTimes: Pulls }
export function createBattle(gift: string, attacker: string, defender: string, now: number, random: () => number): Battle {
  const start = now + PICKUP_MS
  return {
    gift, attacker, defender, start, end: start + BATTLE_MS, tension: 0,
    targets: Array.from({ length: BATTLE_MS / BEAT_MS }, () => .31 + random() * .38),
    pulls: { [attacker]: [], [defender]: [] }, botTimes: {},
  }
}
export function pull(battle: Battle, player: string, received: number, latency = 0) {
  const timing = received - Math.min(85, Math.max(0, latency))
  if (!Object.hasOwn(battle.pulls, player) || timing < battle.start || timing >= battle.end || received >= battle.end) return false
  const elapsed = timing - battle.start
  const beat = Math.floor(elapsed / BEAT_MS)
  const pulses = battle.pulls[player]
  if (pulses[beat] != null) return false
  const distance = Math.abs(elapsed / BEAT_MS - beat - battle.targets[beat])
  pulses[beat] = .07 + .93 * Math.max(0, 1 - distance / .29) ** 1.6
  return true
}
export function strength(battle: Battle, id: string) {
  return battle.pulls[id].reduce((total, force) => total + (force ?? 0), 0)
}
export function updateTension(battle: Battle) {
  battle.tension = (strength(battle, battle.attacker) - strength(battle, battle.defender)) / battle.targets.length
}
export function publicBattle(battle: Battle): BattleView {
  const { gift, attacker, defender, start, end, targets, tension } = battle
  return { gift, attacker, defender, start, end, targets: [...targets], tension }
}
