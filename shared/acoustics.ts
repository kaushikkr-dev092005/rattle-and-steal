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
// Coerces untrusted values (for example model output) into a legal description, or returns undefined.
export function coerceAcoustics(input: unknown): Acoustics | undefined {
  if (!input || typeof input !== 'object') return
  const raw = input as Record<string, unknown>
  const material = (MATERIALS as readonly unknown[]).includes(raw.material) ? raw.material as Material : undefined
  const massClass = (MASS_CLASSES as readonly unknown[]).includes(raw.massClass) ? raw.massClass as MassClass : undefined
  if (!material || !massClass || typeof raw.hollowness !== 'number' || typeof raw.pieces !== 'number') return
  if (!Number.isFinite(raw.hollowness) || !Number.isFinite(raw.pieces)) return
  return { material, massClass, hollowness: Math.round(clamp(raw.hollowness, 0, 1) * 100) / 100, pieces: Math.round(clamp(raw.pieces, 1, MAX_PIECES)) }
}
