import { createHmac } from 'node:crypto'
import type { Model, SoundCue, Treasure } from '../../shared/protocol.ts'
import { clamp, CONFUSABLE, MASS_CLASSES, massClassOf, MAX_PIECES, type AcousticSignature, type Acoustics } from '../../shared/acoustics.ts'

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
function item(model: Model, name: string, value: number, mass: number, families: Family[], acoustics: Omit<Acoustics, 'massClass'>) {
  const rarity: Treasure['rarity'] = value >= 75 ? 'Heirloom' : value >= 40 ? 'Curio' : value >= 15 ? 'Everyday' : 'Bah humbug'
  return { treasure: { model, name, value, rarity }, mass, families, acoustics: { ...acoustics, massClass: massClassOf(mass) } as Acoustics }
}
export const catalog = [
  item('watch', 'Golden pocket watch', 100, .53, ['mechanical', 'ring'], { material: 'metal', hollowness: .3, pieces: 5 }),
  item('crystal', 'Crystal snowflake', 85, .36, ['clink', 'ring'], { material: 'glass', hollowness: .45, pieces: 1 }),
  item('music', 'Antique music box', 75, .70, ['mechanical', 'hollow'], { material: 'wood', hollowness: .8, pieces: 3 }),
  item('bell', 'Golden bell', 70, .48, ['ring', 'clink'], { material: 'metal', hollowness: .9, pieces: 2 }),
  item('coins', 'Silver coins', 60, .76, ['loose', 'ring'], { material: 'metal', hollowness: .2, pieces: 8 }),
  item('perfume', 'Perfume bottle', 50, .63, ['sloshing', 'clink'], { material: 'glass', hollowness: .6, pieces: 1 }),
  item('candy', 'Candy jar', 40, .67, ['loose', 'clink'], { material: 'glass', hollowness: .5, pieces: 7 }),
  item('toy', 'Wooden toy', 30, .43, ['knock', 'hollow'], { material: 'wood', hollowness: .35, pieces: 2 }),
  item('mug', 'Ceramic mug', 25, .61, ['knock', 'clink'], { material: 'ceramic', hollowness: .7, pieces: 1 }),
  item('socks', 'Woolen socks', 15, .27, ['soft', 'knock'], { material: 'plush', hollowness: 0, pieces: 1 }),
  item('tin', 'Empty tin', 5, .30, ['hollow', 'ring'], { material: 'metal', hollowness: 1, pieces: 1 }),
  item('coal', 'Lump of coal', -10, .83, ['knock', 'soft'], { material: 'stone', hollowness: .05, pieces: 3 }),
]
export function soundCue(content: number, gift: string, intensity: number, pan: number, random: () => number): SoundCue {
  const item = catalog[content]
  const profile = profiles[item.families[Math.floor(random() * item.families.length)]]
  const count = Math.max(1, Math.min(5, Math.round(profile.hits * (.42 + intensity * .73))))
  return {
    gift, pan, intensity: Math.round(intensity * 100) / 100, inertia: Math.max(.15, Math.min(.9, Math.round((item.mass + (random() - .5) * .24) * 8) / 8)),
    clue: profile.description,
    hits: Array.from({ length: count }, (_, i) => ({
      delay: i * (.024 + random() * .037), hz: profile.hz * (.74 + random() * .55),
      tail: profile.tail * (.77 + random() * .46), tone: profile.tone,
      lowpass: profile.lowpass * (.79 + random() * .34),
      gain: (.13 + intensity * .52) * (1 - i / (count + 1)) * (.74 + random() * .26), sweep: profile.sweep,
    })),
  }
}

// Deterministic stream of numbers in [0, 1) derived from the match seed. It never touches the match draw counter,
// so shaking a parcel cannot change which gifts or turn orders a match produces.
export function derivedStream(seed: string, label: string) {
  let counter = 0
  return () => createHmac('sha256', seed).update(label + ':' + counter++).digest().readUInt32BE() / 4294967296
}
// Probabilities of the bounded noise applied to what a shaker hears. A parcel's noise is fixed for the whole match,
// so repeated shaking cannot average it away. The truth stays recoverable but is not decisive.
export const ACOUSTIC_NOISE = { material: .12, massClass: .18, hollowness: .3, pieceDrift: .2 } as const
export function acousticSignature(seed: string, gift: string, seq: number, truth: Acoustics): AcousticSignature {
  const noise = derivedStream(seed, 'acoustic-noise:' + gift)
  const material = noise() < ACOUSTIC_NOISE.material
    ? CONFUSABLE[truth.material][Math.floor(noise() * CONFUSABLE[truth.material].length)] : (noise(), truth.material)
  const shift = noise() < ACOUSTIC_NOISE.massClass ? (noise() < .5 ? -1 : 1) : (noise(), 0)
  const massClass = MASS_CLASSES[clamp(MASS_CLASSES.indexOf(truth.massClass) + shift, 0, MASS_CLASSES.length - 1)]
  const hollowness = Math.round(clamp(truth.hollowness + (noise() - .5) * ACOUSTIC_NOISE.hollowness, 0, 1) * 100) / 100
  const drift = noise()
  const pieces = clamp(truth.pieces + (drift < ACOUSTIC_NOISE.pieceDrift ? -1 : drift > 1 - ACOUSTIC_NOISE.pieceDrift ? 1 : 0), 1, MAX_PIECES)
  const seedValue = Math.floor(derivedStream(seed, 'acoustic-seed:' + gift + ':' + seq)() * 4294967296)
  return { material, massClass, hollowness, pieces, seed: seedValue }
}
// Every written clue a shake can produce. Bots use these to bluff about what they heard.
export const clueDescriptions = Object.values(profiles).map(profile => profile.description)
