import { BEAT_MS } from './protocol.ts'

// The tug-of-war marker is a pure function of server time since the battle started and a per-battle speed pattern
// (one exponent per beat). The server recomputes it to judge a press and the browser draws it predictively.
export const SPEED_MIN = .78
export const SPEED_MAX = 1.32
const clamp01 = (value: number) => Math.min(1, Math.max(0, value))
export const markerPos = (u: number, speed = 1) => clamp01(u) ** speed
export const markerTime = (pos: number, speed = 1) => clamp01(pos) ** (1 / speed)
export function markerAt(elapsedMs: number, speeds?: number[]) {
  const beat = Math.floor(elapsedMs / BEAT_MS)
  const u = elapsedMs / BEAT_MS - beat
  return { beat, u, pos: markerPos(u, speeds?.[beat]) }
}
