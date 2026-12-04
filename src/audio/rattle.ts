import { clamp, type AcousticSignature, type MassClass, type Material } from '../../shared/acoustics.ts'

// Pure planning for the procedural rattle. Web Audio playback lives in engine.ts so this stays deterministic and testable.
export type Mode = { hz: number; decay: number; gain: number }
export type Impact = { at: number; gain: number; bright: number; modes: Mode[]; noise?: { hz: number; decay: number; gain: number } }
export type RattlePlan = { impacts: Impact[]; duration: number; peak: number }

export const MAX_IMPACTS = 14
export const MAX_VOICES = 36 // oscillators plus noise sources one rattle may start

interface Profile { base: number; ratios: number[]; levels: number[]; decay: number; level: number; noise: number; noiseHz: number; noiseDecay: number }
// Modal synthesis: each impact is a sum of damped sinusoids. Ratios are the partials of a typical struck object of that material.
const profiles: Record<Material, Profile> = {
  glass: { base: 2300, ratios: [1, 2.32, 4.25, 6.63], levels: [1, .6, .36, .2], decay: .95, level: .3, noise: .05, noiseHz: 7000, noiseDecay: .02 },
  metal: { base: 1500, ratios: [1, 2.76, 5.4, 8.93], levels: [1, .72, .5, .34], decay: .55, level: .3, noise: .12, noiseHz: 9000, noiseDecay: .03 },
  wood: { base: 430, ratios: [1, 2.57, 4.64], levels: [1, .45, .2], decay: .1, level: .46, noise: .1, noiseHz: 2400, noiseDecay: .03 },
  ceramic: { base: 1100, ratios: [1, 2.14, 3.9, 6.1], levels: [1, .55, .3, .15], decay: .26, level: .36, noise: .08, noiseHz: 4800, noiseDecay: .03 },
  stone: { base: 230, ratios: [1, 1.7, 2.9], levels: [1, .4, .15], decay: .07, level: .5, noise: .16, noiseHz: 1800, noiseDecay: .04 },
  paper: { base: 0, ratios: [], levels: [], decay: 0, level: 0, noise: .3, noiseHz: 3600, noiseDecay: .05 },
  plush: { base: 78, ratios: [1], levels: [1], decay: .1, level: .12, noise: .05, noiseHz: 320, noiseDecay: .08 },
}
const pitch: Record<MassClass, number> = { light: 1.35, medium: 1, heavy: .72 }
const ring: Record<MassClass, number> = { light: .85, medium: 1, heavy: 1.2 }

export function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6D2B79F5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
export function impactCount(pieces: number, intensity: number) {
  return clamp(Math.round(pieces * (.4 + intensity * .9)), 1, MAX_IMPACTS)
}
const voices = (impact: Impact) => impact.modes.length + (impact.noise ? 1 : 0)

export function planRattle(signature: AcousticSignature, intensityInput: number): RattlePlan {
  const intensity = clamp(Number.isFinite(intensityInput) ? intensityInput : 0, 0, 1)
  const random = mulberry32(signature.seed)
  const profile = profiles[signature.material]
  const count = impactCount(signature.pieces, intensity)
  const loud = .12 + .88 * intensity ** 1.3
  const bright = intensity
  let at = 0
  const impacts: Impact[] = []
  for (let i = 0; i < count; i++) {
    const level = loud * (1 - i / (count + 2)) * (.7 + random() * .3)
    const detune = 1 + (random() - .5) * .12 // each loose piece rings at a slightly different pitch
    const base = profile.base * pitch[signature.massClass] * detune
    const decay = profile.decay * ring[signature.massClass] * (1 + signature.hollowness * .6) * (.8 + random() * .4)
    const modes: Mode[] = profile.ratios.map((ratio, m) => ({
      hz: Math.round(base * ratio * 10) / 10, decay: decay / (1 + m * .45),
      gain: profile.level * profile.levels[m] * level * (m === 0 ? 1 : .35 + .65 * bright),
    }))
    if (profile.level > 0 && signature.hollowness > .35) {
      // A hollow body adds a low resonance under the struck partials.
      modes.push({ hz: Math.round(base * .31 * 10) / 10, decay: decay * 1.4, gain: profile.level * level * signature.hollowness * .55 })
    }
    impacts.push({
      at: Math.round(at * 1000) / 1000, gain: level, bright,
      modes: modes.filter(mode => mode.gain > .002),
      noise: profile.noise > 0 ? { hz: Math.round(profile.noiseHz * (.5 + .5 * bright) * (.9 + random() * .2)), decay: profile.noiseDecay * (1 + random() * .5), gain: profile.noise * level * (.5 + bright * .5) } : undefined,
    })
    at += (.014 + random() * .05) * (1.25 - intensity * .5)
  }
  // Polyphony cap: when a rattle would start too many voices, drop its quietest impacts first.
  let total = impacts.reduce((sum, impact) => sum + voices(impact), 0)
  while (total > MAX_VOICES && impacts.length > 1) {
    let quiet = 0
    impacts.forEach((impact, i) => { if (impact.gain < impacts[quiet].gain) quiet = i })
    total -= voices(impacts[quiet])
    impacts.splice(quiet, 1)
  }
  const duration = Math.max(...impacts.map(impact => impact.at + Math.max(impact.noise?.decay ?? 0, ...impact.modes.map(mode => mode.decay))))
  return { impacts, duration, peak: Math.max(...impacts.map(impact => impact.gain)) }
}

// Haptic echo of a rattle: one short pulse per impact (vibrate, pause, vibrate...), scaled by strength. At most 8 pulses.
export function hapticPattern(plan: RattlePlan): number[] {
  const pattern: number[] = []
  let cursor = 0
  for (const impact of plan.impacts.slice(0, 8)) {
    const at = Math.round(impact.at * 1000)
    const length = Math.round(8 + impact.gain * 26)
    if (pattern.length) pattern.push(Math.max(10, at - cursor))
    pattern.push(length)
    cursor = at + length
  }
  return pattern
}