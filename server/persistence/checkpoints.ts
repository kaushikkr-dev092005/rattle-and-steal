import { getStore } from '@netlify/blobs'
import type { Match } from '../game/match.ts'
import type { Place } from '../../shared/globe.ts'

export type Checkpoint = {
  schema: 1; match: Match; expires: number; frozenAt?: number;
  seats: Record<string, { player: string; destination: string; actions: string[]; place?: Place }>;
}
type Operation = { key: string; value: unknown; attempt: number }
export interface Storage {
  get(key: string): Promise<unknown>
  setJSON(key: string, value: unknown): Promise<unknown>
  delete(key: string): Promise<unknown>
  list(options: { prefix: string }): Promise<{ blobs: { key: string }[] }>
}
export class Checkpoints {
  private store?: Storage
  private queue = new Map<string, Operation>()
  private writing?: Promise<void>
  private failed = false
  private lastWrite = false
  constructor(store?: Storage) { this.store = store }
  enableBlobs() {
    try { this.store = netlifyStorage() }
    catch { this.failed = true }
  }
  get pending() { return this.queue.size + Number(!!this.writing) }
  get status() {
    if (!this.store) return this.failed ? 'Unavailable' : 'Process memory'
    if (this.failed) return 'Degraded'
    return this.pending ? 'Saving' : this.lastWrite ? 'Saved to persistent storage' : 'Persistent storage ready'
  }
  async recover(capacity: number) {
    if (!this.store) return []
    try {
      const { blobs } = await this.store.list({ prefix: 'room/' })
      const keys = blobs.slice(-capacity).map(blob => blob.key)
      return (await Promise.all(keys.map(key => this.find(key.slice(5))))).filter((row): row is Checkpoint => !!row)
    } catch { this.failed = true; return [] }
  }
  async find(code: string) {
    if (!this.store) return
    try {
      const row = await this.store.get('room/' + code) as Partial<Checkpoint> | null
      if (row?.schema === 1 && row.match?.code === code && row.seats) {
        if ((row.expires ?? 0) > Date.now()) return row as Checkpoint
        this.remove(code)
      }
    } catch { this.failed = true }
  }
  save(row: Checkpoint) { this.enqueue('room/' + row.match.code, row) }
  remove(code: string) { this.enqueue('room/' + code, null) }
  archive(row: Checkpoint, result: unknown, stats: unknown) {
    const key = row.match.code + '-' + row.match.seed.slice(0, 16)
    // Schema 2 adds the seed, the judged press tape and the structured timeline to the original text log. It is audit data
    // kept server-side. Replaying the exact match would also need every player action, which is not recorded.
    this.enqueue('match/' + key, { schema: 2, mode: row.match.mode, result, events: row.match.events, seed: row.match.seed, tape: row.match.tape ?? [], timeline: row.match.timeline ?? [] })
    this.enqueue('stats/' + key, { schema: 1, mode: row.match.mode, stats })
  }
  // Generic keyed records (replays, the globe ring). Same coalescing queue and retries as checkpoints.
  put(key: string, value: unknown) { this.enqueue(key, value) }
  async read(key: string) {
    if (!this.store) return
    try { return await this.store.get(key) ?? undefined } catch { this.failed = true }
  }
  private enqueue(key: string, value: unknown) {
    if (!this.store) return
    // Coalesce snapshots waiting behind a write, retaining their latest state.
    this.queue.set(key, { key, value: structuredClone(value), attempt: 0 })
    if (this.queue.size > 512) this.queue.delete(this.queue.keys().next().value!)
    this.run()
  }
  private run() {
    if (this.writing) return
    this.writing = this.flush().finally(() => {
      this.writing = undefined
      if (this.queue.size) this.run()
    })
  }
  private async flush() {
    for (const [key, work] of this.queue) {
      this.queue.delete(key)
      try {
        if (work.value === null) await this.store!.delete(key)
        else await this.store!.setJSON(key, work.value)
        this.failed = false
        this.lastWrite = true
      } catch {
        this.failed = true
        if (work.attempt < 2 && !this.queue.has(key)) {
          this.queue.set(key, { ...work, attempt: work.attempt + 1 })
          await new Promise(resolve => setTimeout(resolve, 200 * (work.attempt + 1)))
        }
      }
    }
  }
  async drain() { while (this.writing) await this.writing }
}

export function netlifyStorage(): Storage {
  const store = getStore({ name: 'rattle-steal-v1', consistency: 'strong' })
  return {
    get: key => store.get(key, { type: 'json' }),
    setJSON: (key, value) => store.setJSON(key, value),
    delete: key => store.delete(key),
    list: options => store.list(options),
  }
}
