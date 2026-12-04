// A finished match as a timeline of public facts. Replays are read-only, addressed by an unguessable id, and contain no
// seed, no reconnect token, no address and no hidden gift. Schema 2 is additive to the schema 1 archive, which kept only text.
export type ReplayTreasure = { name: string; value: number; model: string; rarity: string }
export type ReplayEntry =
  | { t: 'round'; at: number; round: number }
  | { t: 'reveal'; at: number; player: string; gift: ReplayTreasure }
  | { t: 'battle'; at: number; attacker: string; defender: string; gift: ReplayTreasure; forces: Record<string, number[]>; targets: number[]; speeds?: number[]; winner: string }
export type ReplayPlayer = { id: string; name: string; bot: boolean; seat: number; score: number; inventory: ReplayTreasure[] }
export type ReplayRecord = { schema: 2; id: string; mode: string; createdAt: number; players: ReplayPlayer[]; winners: string[]; timeline: ReplayEntry[] }
export const REPLAY_ID = /^[A-Za-z0-9_-]{16}$/

export type Heist = { index: number; attacker: string; defender: string; gift: ReplayTreasure; margin: number; stolen: boolean; drama: number }
const total = (forces: number[] = []) => forces.reduce((sum, force) => sum + (force || 0), 0)
// The most dramatic tug: the closest finish, weighted by the value that changed hands. Steals beat defences of equal closeness.
export function heistOfTheMatch(record: Pick<ReplayRecord, 'timeline'>): Heist | undefined {
  let best: Heist | undefined
  record.timeline.forEach((entry, index) => {
    if (entry.t !== 'battle') return
    const margin = Math.abs(total(entry.forces[entry.attacker]) - total(entry.forces[entry.defender])) / Math.max(1, entry.targets.length)
    const stolen = entry.winner === entry.attacker
    const drama = 100 * (1 - Math.min(1, margin)) + Math.max(0, entry.gift.value) / 2 + (stolen ? 15 : 0)
    if (!best || drama > best.drama) best = { index, attacker: entry.attacker, defender: entry.defender, gift: entry.gift, margin, stolen, drama }
  })
  return best
}
export function isReplayRecord(value: unknown): value is ReplayRecord {
  const record = value as ReplayRecord
  return !!record && record.schema === 2 && typeof record.id === 'string' && Array.isArray(record.players) && Array.isArray(record.timeline) && Array.isArray(record.winners)
}
