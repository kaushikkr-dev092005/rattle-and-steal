import { z } from 'zod'

// Physical description of a gift, used to synthesize its rattle in the browser.
export const MATERIALS = ['glass', 'metal', 'wood', 'ceramic', 'stone', 'paper', 'plush'] as const
export const MASS_CLASSES = ['light', 'medium', 'heavy'] as const
export const MAX_PIECES = 8
export type Material = typeof MATERIALS[number]
export type MassClass = typeof MASS_CLASSES[number]

export const AcousticsSchema = z.strictObject({
  material: z.enum(MATERIALS),
  massClass: z.enum(MASS_CLASSES),
  hollowness: z.number().min(0).max(1),
  pieces: z.number().int().min(1).max(MAX_PIECES),
})
export type Acoustics = z.infer<typeof AcousticsSchema>

// What a shaking player is allowed to hear: the true description after bounded server-side noise, plus an audio seed.
export const SignatureSchema = AcousticsSchema.extend({ seed: z.number().int().min(0).max(0xffffffff) })
export type AcousticSignature = z.infer<typeof SignatureSchema>

// Materials the ear can plausibly mistake for each other. The server only ever substitutes within these sets.
export const CONFUSABLE: Record<Material, Material[]> = {
  glass: ['ceramic', 'metal'], metal: ['glass', 'stone'], wood: ['ceramic', 'stone'],
  ceramic: ['glass', 'wood'], stone: ['wood', 'metal'], paper: ['plush', 'wood'], plush: ['paper'],
}
export function massClassOf(mass: number): MassClass { return mass < .4 ? 'light' : mass < .65 ? 'medium' : 'heavy' }
export const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))
// Words a model tends to use for the seven materials and three weights. Anything not listed here is still rejected.
const MATERIAL_WORDS: Record<string, Material> = {
  glass: 'glass', crystal: 'glass', porcelain: 'ceramic', ceramic: 'ceramic', clay: 'ceramic', pottery: 'ceramic', metal: 'metal', steel: 'metal', iron: 'metal',
  brass: 'metal', gold: 'metal', silver: 'metal', copper: 'metal', tin: 'metal', aluminum: 'metal', aluminium: 'metal', wood: 'wood', wooden: 'wood', plastic: 'wood', bamboo: 'wood',
  stone: 'stone', rock: 'stone', coal: 'stone', marble: 'stone', paper: 'paper', cardboard: 'paper', card: 'paper', plush: 'plush', fabric: 'plush', cloth: 'plush', cotton: 'plush',
  wool: 'plush', felt: 'plush', foam: 'plush', rubber: 'plush', soft: 'plush', leather: 'plush', fur: 'plush',
}
const MASS_WORDS: Record<string, MassClass> = { light: 'light', lightweight: 'light', small: 'light', medium: 'medium', mid: 'medium', moderate: 'medium', heavy: 'heavy', 'very heavy': 'heavy', dense: 'heavy', large: 'heavy' }
const word = (value: unknown) => typeof value === 'string' ? value.trim().toLowerCase() : ''
// Coerces untrusted values (for example model output) into a legal description, or returns undefined.
export function coerceAcoustics(input: unknown): Acoustics | undefined {
  if (!input || typeof input !== 'object') return
  const raw = input as Record<string, unknown>
  const material = MATERIAL_WORDS[word(raw.material)]
  const massClass = MASS_WORDS[word(raw.massClass)]
  if (!material || !massClass || typeof raw.hollowness !== 'number' || typeof raw.pieces !== 'number') return
  if (!Number.isFinite(raw.hollowness) || !Number.isFinite(raw.pieces)) return
  return { material, massClass, hollowness: Math.round(clamp(raw.hollowness, 0, 1) * 100) / 100, pieces: Math.round(clamp(raw.pieces, 1, MAX_PIECES)) }
}
