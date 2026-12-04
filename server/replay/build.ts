import { publicPlayers, type Match } from '../game/match.ts'
import type { ReplayRecord } from '../../shared/replay.ts'

export const REPLAY_TTL = 30 * 24 * 3_600_000
// A public, read-only account of a finished match. It carries what every player at the table saw and nothing else:
// no seed, no tokens, no addresses, no places and no unopened gift.
export function buildReplay(match: Match, id: string, now: number): ReplayRecord {
  return {
    schema: 2, id, mode: match.mode, createdAt: now, winners: [...match.winners],
    players: publicPlayers(match).map(({ id: player, name, bot, seat, score, inventory }) => ({ id: player, name, bot, seat, score, inventory })),
    timeline: structuredClone(match.timeline ?? []),
  }
}
