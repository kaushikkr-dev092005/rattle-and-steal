import { createHash } from 'node:crypto'
import type { Storage } from '../persistence/checkpoints.ts'
import { Limit } from '../security/admission.ts'
import { personalities, type Personality } from '../bots/strategy.ts'
import { banterPrompt, banterSystemPrompt, pickLine, validatePersona } from './banter.ts'
import { DEFAULT_MODEL, extractJson, functionClient, gatewayPresence, hasGateway, sdkClient, type AiClient, type Env } from './client.ts'
import { cleanTheme, passesFilter } from './sanitize.ts'
import { checkPack, packPrompt, packSystemPrompt, validatePack, type GiftSpec } from './packs.ts'
import { cannedBanter, personas, type BanterBook, type BanterEvent } from './personas.ts'

export const TABLE_CALL_CAP = 8 // model calls a single table may cause, across banter and themes
export const BANTER_VARIANTS = 3
const BANTER_TTL = 6 * 3_600_000
const FAILURE_BACKOFF = 5 * 60_000
export type Mode = 'off' | 'direct' | 'function'
export type ThemeResult = { status: 'ready'; pack: GiftSpec[]; source: 'model' | 'cache' } | { status: 'fallback'; reason: string }
export type AiOptions = { env?: Env; client?: AiClient; store?: Storage; now?: () => number; log?: (line: string) => void; timeoutMs?: number }

export class AiService {
  private env: Env
  private client?: AiClient
  private store?: Storage
  private now: () => number
  private log: (line: string) => void
  readonly mode: Mode
  readonly model: string
  readonly timeoutMs: number
  readonly reason: string
  private tableCalls = new Map<string, number>()
  private minute = new Limit(20, 60_000, 4)
  private themes = new Limit(3, 10 * 60_000, 4096)
  private books = new Map<string, { book: BanterBook; at: number }>()
  private packs = new Map<string, GiftSpec[] | null>()
  private loading = new Map<string, Promise<void>>()
  private failedAt = new Map<string, number>()
  readonly stats = { calls: 0, failures: 0, timeouts: 0, rejected: 0, cacheHits: 0, capped: 0, throttled: 0, inputTokens: 0, outputTokens: 0, packsReady: 0, packsFallback: 0, bookModelLines: 0, lastError: '', lastMs: 0, lastReject: '', lastStop: '', lastShape: '' }

  constructor(options: AiOptions = {}) {
    this.env = options.env ?? process.env
    this.now = options.now ?? Date.now
    this.log = options.log ?? (line => console.info(line))
    this.store = options.store
    this.model = this.env.AI_MODEL || DEFAULT_MODEL
    this.timeoutMs = options.timeoutMs ?? (Number(this.env.AI_TIMEOUT_MS) > 0 ? Math.min(10_000, Number(this.env.AI_TIMEOUT_MS)) : 4000)
    const presence = gatewayPresence(this.env)
    const switchedOff = ['0', 'false', 'off', 'no'].includes((this.env.AI_ENABLED ?? '1').trim().toLowerCase())
    if (switchedOff) { this.mode = 'off'; this.reason = 'AI_ENABLED is off' }
    else if (options.client) { this.mode = 'direct'; this.client = options.client; this.reason = 'injected client' }
    else if (this.env.AI_MODE === 'function' && this.env.AI_FUNCTION_URL && this.env.AI_PROXY_SECRET) {
      this.mode = 'function'; this.client = functionClient(this.env.AI_FUNCTION_URL, this.env.AI_PROXY_SECRET); this.reason = 'function proxy'
    } else if (hasGateway(presence)) { this.mode = 'direct'; this.client = sdkClient(this.model); this.reason = 'gateway variables present' }
    else { this.mode = 'off'; this.reason = 'no gateway variables in this process' }
    // Presence only, never values.
    this.log(`ai: mode=${this.mode} model=${this.model} reason="${this.reason}" vars=${JSON.stringify(presence)}`)
  }
  get available() { return this.mode !== 'off' }
  setStore(store: Storage) { this.store = store }
  status() {
    return { mode: this.mode, model: this.model, reason: this.reason, gateway: gatewayPresence(this.env), timeoutMs: this.timeoutMs, ...this.stats }
  }

  // The banter book for a table variant: the model's lines when cached, canned lines otherwise. Always synchronous and safe.
  book(variant: string): BanterBook { return this.books.get(variant)?.book ?? cannedBanter }
  line(variant: string, persona: Personality, event: BanterEvent, random: () => number, sound?: string) {
    return pickLine(this.book(variant), persona, event, random, sound)
  }
  async prepareBanter(table: string, variant: string): Promise<void> {
    if (!this.available) return
    const cached = this.books.get(variant)
    if (cached && this.now() - cached.at < BANTER_TTL) { this.stats.cacheHits++; return }
    if (this.now() - (this.failedAt.get('banter:' + variant) ?? -Infinity) < FAILURE_BACKOFF) return
    const pending = this.loading.get(variant) ?? this.loadBanter(table, variant)
    this.loading.set(variant, pending)
    try { await pending } finally { this.loading.delete(variant) }
  }
  private async loadBanter(table: string, variant: string) {
    const key = 'ai/banter-' + variant
    const stored = await this.read(key) as { at?: number; book?: BanterBook } | undefined
    if (stored?.book && typeof stored.at === 'number' && this.now() - stored.at < BANTER_TTL) {
      const checked = this.checkBook(stored.book)
      if (checked) { this.books.set(variant, { book: checked, at: stored.at }); this.stats.cacheHits++; return }
    }
    const book = { ...cannedBanter } as BanterBook
    let lines = 0
    await Promise.all(personas.map(async persona => {
      const text = await this.call(table, { system: banterSystemPrompt, user: banterPrompt(persona), maxTokens: 1100, timeoutMs: this.timeoutMs })
      const checked = validatePersona(text === undefined ? undefined : extractJson(text), persona.name)
      book[persona.name] = checked.lines
      lines += checked.fromModel
    }))
    this.stats.bookModelLines += lines
    if (!lines) { this.failedAt.set('banter:' + variant, this.now()); return }
    const at = this.now()
    this.books.set(variant, { book, at })
    await this.write(key, { at, book })
  }
  private checkBook(book: BanterBook) {
    const result = {} as BanterBook
    let lines = 0
    for (const persona of personalities) {
      const checked = validatePersona((book as Record<string, unknown>)?.[persona], persona)
      result[persona] = checked.lines
      lines += checked.fromModel
    }
    return lines ? result : undefined
  }

  // Themed gift pack: cached by theme, rate limited per host, regenerated once on a bad reply, otherwise falls back to the default pack.
  async themePack(table: string, host: string, input: string): Promise<ThemeResult> {
    if (!this.available) return { status: 'fallback', reason: 'AI is unavailable' }
    const theme = cleanTheme(input)
    if (theme.length < 3 || !passesFilter(theme)) { this.stats.rejected++; return { status: 'fallback', reason: 'That theme cannot be used.' } }
    const key = createHash('sha256').update(theme.toLowerCase()).digest('hex').slice(0, 24)
    const memory = this.packs.get(key)
    if (memory) { this.stats.cacheHits++; this.stats.packsReady++; return { status: 'ready', pack: memory, source: 'cache' } }
    const stored = validatePack(await this.read('ai/pack-' + key))
    if (stored) { this.packs.set(key, stored); this.stats.cacheHits++; this.stats.packsReady++; return { status: 'ready', pack: stored, source: 'cache' } }
    if (!this.themes.allow(host, this.now())) { this.stats.throttled++; return { status: 'fallback', reason: 'Too many themes. Try again in a few minutes.' } }
    for (let attempt = 0; attempt < 2; attempt++) {
      const text = await this.call(table, { system: packSystemPrompt, user: packPrompt(theme), maxTokens: 1600, timeoutMs: this.timeoutMs })
      if (text === undefined) break
      const parsed = extractJson(text)
      const checked = parsed === undefined ? { why: 'not-json' } : checkPack(parsed)
      const pack = 'pack' in checked ? checked.pack : undefined
      if (pack) {
        this.packs.set(key, pack)
        if (this.packs.size > 200) this.packs.delete(this.packs.keys().next().value!)
        await this.write('ai/pack-' + key, { gifts: pack })
        this.stats.packsReady++
        return { status: 'ready', pack, source: 'model' }
      }
      this.stats.rejected++
      this.stats.lastReject = 'why' in checked ? checked.why : ''
    }
    this.stats.packsFallback++
    return { status: 'fallback', reason: 'The workshop will use the classic gifts.' }
  }

  private async call(table: string, request: Parameters<AiClient['complete']>[0]): Promise<string | undefined> {
    if (!this.client) return
    const used = this.tableCalls.get(table) ?? 0
    if (used >= TABLE_CALL_CAP) { this.stats.capped++; return }
    if (!this.minute.allow('all', this.now())) { this.stats.throttled++; return }
    this.tableCalls.set(table, used + 1)
    if (this.tableCalls.size > 500) this.tableCalls.delete(this.tableCalls.keys().next().value!)
    this.stats.calls++
    const began = this.now()
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const reply = await Promise.race([
        this.client.complete(request),
        new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('AI call timed out')), request.timeoutMs) }),
      ])
      this.stats.inputTokens += reply.inputTokens
      this.stats.outputTokens += reply.outputTokens
      this.stats.lastMs = this.now() - began
      this.stats.lastStop = reply.stop ?? ''
      // Structure only, never model text: length, first character class, fence and brace counts.
      this.stats.lastShape = `chars=${reply.text.length} out=${reply.outputTokens} first=${/[{[]/.test(reply.text.trimStart()[0] ?? '') ? 'json' : /\s/.test(reply.text[0] ?? '') ? 'space' : 'prose'} fenced=${reply.text.includes('```')} braces=${(reply.text.match(/\{/g) ?? []).length}`
      this.log(`ai: call ok ms=${this.stats.lastMs} tokens_in=${reply.inputTokens} tokens_out=${reply.outputTokens}`)
      return reply.text
    } catch (error) {
      this.stats.failures++
      const status = (error as { status?: unknown })?.status // name and HTTP status only: messages can carry URLs
      this.stats.lastError = (error instanceof Error ? error.name : 'error') + (typeof status === 'number' ? ' ' + status : '')
      this.stats.lastMs = this.now() - began
      if (error instanceof Error && /timed out|abort/i.test(error.message + error.name)) this.stats.timeouts++
      this.log('ai: call failed ' + (error instanceof Error ? error.name : 'error'))
    } finally { clearTimeout(timer) }
  }
  private async read(key: string) { try { return await this.store?.get(key) ?? undefined } catch { return undefined } }
  private async write(key: string, value: unknown) { try { await this.store?.setJSON(key, value) } catch { /* cache is best effort */ } }
}
