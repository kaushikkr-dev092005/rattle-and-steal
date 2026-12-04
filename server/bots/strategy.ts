import { BEAT_MS, type GiftView, type PlayerView } from '../../shared/protocol.ts'
import { markerTime } from '../../shared/marker.ts'
export const personalities = ['Hoarder', 'Chaos Uncle', 'Detective', 'Opportunist'] as const
export type Personality = typeof personalities[number]
export const reactions: Record<Personality, string> = {
  Hoarder: 'That belongs in my collection.',
  'Chaos Uncle': 'I have a terrible idea.',
  Detective: 'The clues are starting to add up.',
  Opportunist: 'What a lovely gift you have there.',
}
type BotTurn = { personality: Personality; player: PlayerView; players: PlayerView[]; unopened: GiftView[]; stealable: GiftView[]; heard: Record<string, string>; random: () => number }
const clueAppeal: Record<string, number> = {
  'A bright ringing impact': .8, 'Several light, bright clicks': .75, 'A short series of hard ticks': .84,
  'Several small impacts tumble together': .62, 'A rolling, fluid impact': .59,
  'A solid, low knock': .23, 'A soft, muffled impact': .15, 'A hollow, resonant knock': .33,
}
export function chooseBotAction({ personality, player, players, unopened, stealable, heard, random }: BotTurn) {
  const leading = players.every(other => other.score <= player.score)
  const risk = { Hoarder: leading ? .45 : .87, 'Chaos Uncle': .86, Detective: .23, Opportunist: leading ? .60 : .87 }[personality]
  const targets = [...stealable].sort((a, b) => {
    const value = (gift: GiftView) => (gift.treasure?.value ?? 0) + (personality === 'Opportunist' && players.some(p => p.id === gift.owner && p.assisted) ? 24 : 0)
    return value(b) - value(a)
  })
  const target = personality === 'Chaos Uncle' ? targets[Math.floor(random() * targets.length)] : targets[0]
  if (target && (personality === 'Chaos Uncle' || (target.treasure?.value ?? 0) >= 40) && random() < risk) {
    return { type: 'REQUEST_STEAL', gift: target.id } as const
  }
  const assessed = unopened.map(gift => ({ gift, score: random() * (personality === 'Detective' ? .35 : 1) + (clueAppeal[heard[gift.id]] ?? .38) }))
  assessed.sort((a, b) => b.score - a.score)
  return { type: 'SELECT_GIFT', gift: assessed[0].gift.id } as const
}
export function botPullTimes(start: number, targets: number[], personality: Personality, random: () => number, speeds?: number[]) {
  const error = { Hoarder: .35, 'Chaos Uncle': .49, Detective: .27, Opportunist: .32 }[personality]
  return targets.map((target, i) => random() < .055 ? -1 : Math.round(start + BEAT_MS * (i + markerTime(Math.min(.94, Math.max(.08, target + (random() - .5) * error)), speeds?.[i]))))
}
