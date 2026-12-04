export class Limit {
  private buckets = new Map<string, { count: number; reset: number }>()
  private max: number
  private windowMs: number
  private maximumKeys: number
  constructor(max: number, windowMs: number, maximumKeys = 2048) {
    this.max = max
    this.windowMs = windowMs
    this.maximumKeys = maximumKeys
  }
  allow(key: string, now: number) {
    const entry = this.buckets.get(key)
    if (entry && now < entry.reset) return ++entry.count <= this.max
    if (!entry && this.buckets.size >= this.maximumKeys) {
      this.clean(now)
      if (this.buckets.size >= this.maximumKeys) return false
    }
    this.buckets.set(key, { count: 1, reset: now + this.windowMs })
    return true
  }
  clean(now: number) { for (const [key, bucket] of this.buckets) if (bucket.reset <= now) this.buckets.delete(key) }
}

export function sameOrigin(request: Request, canonical?: string) {
  const header = request.headers.get('origin')
  if (!header) return false
  try {
    const origin = new URL(header)
    const actual = new URL(request.url)
    const site = canonical ? new URL(canonical) : undefined
    return (origin.protocol === 'https:' || origin.hostname === 'localhost' || origin.hostname === '127.0.0.1')
      && (origin.origin === actual.origin || origin.origin === site?.origin)
  } catch { return false }
}
export function cleanName(input: string | undefined) {
  return input?.normalize('NFKC').replace(/[^\p{L}\p{N}\p{M} .'-]/gu, '').trim().replace(/\s+/g, ' ').slice(0, 22) || ''
}
