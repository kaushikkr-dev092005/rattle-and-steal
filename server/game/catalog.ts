import type { Model, SoundCue, Treasure } from '../../shared/protocol.ts'

type Family = 'ring' | 'clink' | 'mechanical' | 'loose' | 'sloshing' | 'knock' | 'soft' | 'hollow'
interface Profile { description: string; hz: number; tone: number; tail: number; lowpass: number; hits: number; sweep: number }
const profiles: Record<Family, Profile> = {
  ring: { description: 'A bright ringing impact', hz: 680, tone: .84, tail: .25, lowpass: 4400, hits: 2, sweep: -.06 },
  clink: { description: 'Several light, bright clicks', hz: 1090, tone: .71, tail: .13, lowpass: 5400, hits: 3, sweep: -.11 },
  mechanical: { description: 'A short series of hard ticks', hz: 570, tone: .57, tail: .09, lowpass: 3600, hits: 3, sweep: -.13 },
  loose: { description: 'Several small impacts tumble together', hz: 460, tone: .38, tail: .09, lowpass: 4700, hits: 5, sweep: -.16 },
  sloshing: { description: 'A rolling, fluid impact', hz: 230, tone: .19, tail: .28, lowpass: 1800, hits: 3, sweep: .67 },
  knock: { description: 'A solid, low knock', hz: 134, tone: .27, tail: .14, lowpass: 1400, hits: 2, sweep: -.27 },
  soft: { description: 'A soft, muffled impact', hz: 82, tone: .19, tail: .19, lowpass: 580, hits: 1, sweep: -.2 },
  hollow: { description: 'A hollow, resonant knock', hz: 330, tone: .52, tail: .19, lowpass: 2200, hits: 2, sweep: -.17 },
}
function item(model: Model, name: string, value: number, mass: number, families: Family[]) {
  const rarity: Treasure['rarity'] = value >= 75 ? 'Heirloom' : value >= 40 ? 'Curio' : value >= 15 ? 'Everyday' : 'Bah humbug'
  return { treasure: { model, name, value, rarity }, mass, families }
}
export const catalog = [
  item('watch', 'Golden pocket watch', 100, .53, ['mechanical', 'ring']),
  item('crystal', 'Crystal snowflake', 85, .36, ['clink', 'ring']),
  item('music', 'Antique music box', 75, .70, ['mechanical', 'hollow']),
  item('bell', 'Golden bell', 70, .48, ['ring', 'clink']),
  item('coins', 'Silver coins', 60, .76, ['loose', 'ring']),
  item('perfume', 'Perfume bottle', 50, .63, ['sloshing', 'clink']),
  item('candy', 'Candy jar', 40, .67, ['loose', 'clink']),
  item('toy', 'Wooden toy', 30, .43, ['knock', 'hollow']),
  item('mug', 'Ceramic mug', 25, .61, ['knock', 'clink']),
  item('socks', 'Woolen socks', 15, .27, ['soft', 'knock']),
  item('tin', 'Empty tin', 5, .30, ['hollow', 'ring']),
  item('coal', 'Lump of coal', -10, .83, ['knock', 'soft']),
]
export function soundCue(content: number, gift: string, intensity: number, pan: number, random: () => number): SoundCue {
  const item = catalog[content]
  const profile = profiles[item.families[Math.floor(random() * item.families.length)]]
  const count = Math.max(1, Math.min(5, Math.round(profile.hits * (.42 + intensity * .73))))
  return {
    gift, pan, inertia: Math.max(.15, Math.min(.9, Math.round((item.mass + (random() - .5) * .24) * 8) / 8)),
    clue: profile.description,
    hits: Array.from({ length: count }, (_, i) => ({
      delay: i * (.024 + random() * .037), hz: profile.hz * (.74 + random() * .55),
      tail: profile.tail * (.77 + random() * .46), tone: profile.tone,
      lowpass: profile.lowpass * (.79 + random() * .34),
      gain: (.13 + intensity * .52) * (1 - i / (count + 1)) * (.74 + random() * .26), sweep: profile.sweep,
    })),
  }
}
