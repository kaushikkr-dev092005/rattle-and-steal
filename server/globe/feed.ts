import { GLOBE_MAX_VIEWERS, GLOBE_RING, isGlobeEvent, type GlobeEvent, type GlobeMessage, type Place } from '../../shared/globe.ts'

export interface Viewer { send(data: string): void; close(code: number, reason: string): void; readonly bufferedAmount?: number }
// Country centroids rounded to whole degrees. A country or city a player opted in with is never turned into anything more precise.
const centroids: Record<string, [number, number]> = {
  US: [39, -98], CA: [56, -106], MX: [23, -102], BR: [-10, -52], AR: [-34, -64], CL: [-35, -71], CO: [4, -72], PE: [-10, -76], VE: [8, -66],
  GB: [54, -2], IE: [53, -8], FR: [46, 2], DE: [51, 10], ES: [40, -4], PT: [39, -8], IT: [42, 12], NL: [52, 5], BE: [51, 5], CH: [47, 8],
  AT: [47, 14], SE: [62, 15], NO: [61, 9], FI: [64, 26], DK: [56, 10], PL: [52, 19], CZ: [50, 15], UA: [49, 32], RO: [46, 25], GR: [39, 22],
  TR: [39, 35], RU: [60, 90], KZ: [48, 67], IN: [21, 78], PK: [30, 70], BD: [24, 90], CN: [35, 103], JP: [36, 138], KR: [36, 128], TW: [24, 121],
  TH: [15, 101], VN: [16, 108], MY: [4, 102], SG: [1, 104], ID: [-2, 118], PH: [13, 122], AU: [-25, 134], NZ: [-41, 174], ZA: [-29, 24],
  EG: [27, 30], NG: [10, 8], KE: [0, 38], ET: [9, 40], MA: [32, -6], SA: [24, 45], AE: [24, 54], IL: [31, 35], IR: [32, 53], IQ: [33, 44],
}
export const centroidFor = (country: string | undefined) => centroids[(country ?? '').toUpperCase()]
// Coarse place for a player who opted in. Only the label the player already chose to share, at a country centroid.
export function placeFor(label: string, country: string | undefined): Place | undefined {
  const centre = centroidFor(country)
  const clean = label.replace(/[^\p{L}\p{N}\p{M} .'-]/gu, '').trim().slice(0, 40)
  return centre && clean ? { label: clean, lat: centre[0], lon: centre[1], real: true } : undefined
}
const coarse = (place: Place): Place => ({ label: place.label.slice(0, 40), lat: Math.round(place.lat), lon: Math.round(place.lon), real: place.real })

// In-memory ring of the most recent steals plus a live fan-out. Safe to lose: a restart simply starts from the saved ring.
export class GlobeFeed {
  readonly ring: GlobeEvent[] = []
  private viewers = new Set<Viewer>()
  private seq = 0
  private tokens = 5
  private refilled?: number
  dropped = 0
  dirty = false
  get viewerCount() { return this.viewers.size }
  push(from: Place, to: Place, now = Date.now()): GlobeEvent | undefined {
    this.tokens = Math.min(5, this.tokens + Math.max(0, now - (this.refilled ?? now)) / 200) // five events a second, bursts of five
    this.refilled = now
    if (this.tokens < 1) { this.dropped++; return }
    this.tokens--
    const event: GlobeEvent = { id: ++this.seq, ts: now, from: coarse(from), to: coarse(to) }
    this.ring.push(event)
    if (this.ring.length > GLOBE_RING) this.ring.shift()
    this.dirty = true
    const message = JSON.stringify({ type: 'GLOBE_EVENT', event, v: 1 } satisfies GlobeMessage)
    for (const viewer of this.viewers) this.send(viewer, message)
    return event
  }
  attach(viewer: Viewer) {
    if (this.viewers.size >= GLOBE_MAX_VIEWERS) return false
    this.viewers.add(viewer)
    this.send(viewer, JSON.stringify({ type: 'GLOBE_SNAPSHOT', events: this.ring, v: 1 } satisfies GlobeMessage))
    return true
  }
  detach(viewer: Viewer) { this.viewers.delete(viewer) }
  closeAll(code: number, reason: string) {
    for (const viewer of this.viewers) { try { viewer.close(code, reason) } catch { /* already gone */ } }
    this.viewers.clear()
  }
  private send(viewer: Viewer, data: string) {
    if ((viewer.bufferedAmount ?? 0) > 64_000) return // a slow viewer misses events instead of slowing the table
    try { viewer.send(data) } catch { this.viewers.delete(viewer) }
  }
  load(rows: unknown) {
    if (!Array.isArray(rows)) return
    this.ring.length = 0
    for (const row of rows.slice(-GLOBE_RING)) if (isGlobeEvent(row)) this.ring.push(coarseEvent(row))
    this.seq = this.ring.reduce((max, event) => Math.max(max, event.id), 0)
  }
}
const coarseEvent = (event: GlobeEvent): GlobeEvent => ({ id: event.id, ts: event.ts, from: coarse(event.from), to: coarse(event.to) })
