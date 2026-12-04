import { clamp } from '../../shared/acoustics.ts'

// Shake bursts are sampled over a window at least this long, so the client never sends more than about 8 intents a second.
export const SHAKE_WINDOW_MS = 120
export const SHAKE_FLOOR = 7 // m/s² of linear acceleration below which hand movement is ignored
export const SHAKE_CEILING = 30 // m/s² treated as a full-strength shake

export function normalizeIntensity(magnitude: number, floor = SHAKE_FLOOR, ceiling = SHAKE_CEILING) {
  if (!Number.isFinite(magnitude) || magnitude < floor) return 0
  return Math.round(clamp(.1 + .9 * (magnitude - floor) / (ceiling - floor), 0, 1) * 100) / 100
}

type Sample = { x: number | null; y: number | null; z: number | null }
// Turns raw accelerometer samples into at most one 0-1 intensity per window. If the device only reports
// acceleration including gravity, a one-pole filter removes gravity first (a high-pass on the signal).
export class ShakeDetector {
  private gravity?: [number, number, number]
  private windowStart = -Infinity
  private peak = 0
  private readonly alpha: number
  constructor(alpha = .12) { this.alpha = alpha }
  push(time: number, linear: Sample | null, withGravity: Sample | null): number | undefined {
    let magnitude = 0
    if (linear && linear.x != null && linear.y != null && linear.z != null) {
      magnitude = Math.hypot(linear.x, linear.y, linear.z)
    } else if (withGravity && withGravity.x != null && withGravity.y != null && withGravity.z != null) {
      const { x, y, z } = withGravity
      const g = this.gravity ??= [x, y, z]
      g[0] += this.alpha * (x - g[0]); g[1] += this.alpha * (y - g[1]); g[2] += this.alpha * (z - g[2])
      magnitude = Math.hypot(x - g[0], y - g[1], z - g[2])
    }
    this.peak = Math.max(this.peak, magnitude)
    if (time - this.windowStart < SHAKE_WINDOW_MS) return
    const intensity = normalizeIntensity(this.peak)
    this.windowStart = time
    this.peak = 0
    return intensity > 0 ? intensity : undefined
  }
  reset() { this.gravity = undefined; this.peak = 0; this.windowStart = -Infinity }
}

