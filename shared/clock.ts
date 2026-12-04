// NTP-style clock estimation over the existing PING/PONG round trip. Pure, so the browser and the tests share it.
export type ClockSample = { rtt: number; offset: number }
export type ClockEstimate = { offset: number; rtt: number; jitter: number; samples: number }
export const MIN_SYNC_SAMPLES = 8
export const SYNC_BURST = 9
export const SYNC_INTERVAL_MS = 30_000

// t0: client send time, serverAt: server clock when it replied, t3: client receive time. Same client clock for t0 and t3.
export function clockSample(t0: number, serverAt: number, t3: number): ClockSample {
  const rtt = Math.max(0, t3 - t0)
  return { rtt, offset: serverAt - (t0 + rtt / 2) }
}
const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = sorted.length >> 1
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}
// Samples with the lowest round trips are the least distorted by queueing, so the offset is the median of the best half.
export function estimateClock(samples: ClockSample[]): ClockEstimate | undefined {
  const valid = samples.filter(sample => Number.isFinite(sample.rtt) && Number.isFinite(sample.offset))
  if (valid.length < 3) return
  const best = [...valid].sort((a, b) => a.rtt - b.rtt).slice(0, Math.max(3, Math.ceil(valid.length / 2)))
  const rtt = median(best.map(sample => sample.rtt))
  const all = median(valid.map(sample => sample.rtt))
  const jitter = valid.reduce((sum, sample) => sum + Math.abs(sample.rtt - all), 0) / valid.length
  return { offset: median(best.map(sample => sample.offset)), rtt, jitter, samples: valid.length }
}
// One-way delay the game is willing to compensate for, never more than the configured cap.
export const compensation = (rtt: number, max: number) => Math.min(max, Math.max(0, rtt) / 2)
