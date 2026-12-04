import { createHash, randomBytes, randomInt } from 'node:crypto'
import { monitorEventLoopDelay, performance } from 'node:perf_hooks'
import { MAX_MESSAGE, VERSION, type ClientMessage, type Metrics, type Mode, type Payload } from '../../shared/protocol.ts'
import { ClientSchema } from '../../shared/client-schema.ts'
import { readFeatures, type Features } from '../../shared/features.ts'
import { applyMove, advance, createMatch, nextWake, publicPlayers, shiftMatch, snapshot, startMatch, type Context, type Match } from '../game/match.ts'
import { AiService, BANTER_VARIANTS } from '../ai/service.ts'
import { cleanTheme } from '../ai/sanitize.ts'
import { derivedStream } from '../game/catalog.ts'
import { EMOTE_GAP_MS, FLUSH_MS, PREDICTION_POINTS, SPECTATOR_CAP, type CrowdCounts, type Emote, type Side } from '../../shared/crowd.ts'
import { GlobeFeed, placeFor, type Viewer } from '../globe/feed.ts'
import { FICTIONAL_CITIES, GLOBE_PATH, type Place } from '../../shared/globe.ts'
import { isReplayRecord, REPLAY_ID, type ReplayRecord } from '../../shared/replay.ts'
import { buildReplay, REPLAY_TTL } from '../replay/build.ts'
import { FAIR_DEFAULT, TICK_MS, type FairConfig } from '../battles/timing.ts'
import { Checkpoints, netlifyStorage, type Checkpoint } from '../persistence/checkpoints.ts'
import { cleanName, Limit } from '../security/admission.ts'

export const ROOM_CAPACITY = 80
export const SOCKET_CAPACITY = 320
const PUBLIC_WAIT = 12_000
const TTL = 9 * 60_000
const TOKEN_ACTIONS = 128
const codeChars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const names = ['Juniper', 'Mistletoe', 'Chestnut', 'Nutmeg', 'Cinnamon', 'Holly', 'Ginger', 'Clove']
const destinations = ['Frostpine', 'Candlewick', 'Mistletoe Hollow', 'Snowberry Lane', 'North Star Post']
const digest = (value: string) => createHash('sha256').update(value).digest('hex')

type Seat = Checkpoint['seats'][string]
type Fan = { id: string; name: string; points: number; lastEmote: number }
type Crowd = { fans: Set<Link>; pending: CrowdCounts; energy: number; timer?: ReturnType<typeof setTimeout>; predictions: Map<string, { step: number; side: Side }> }
type Room = { crowd?: Crowd; match: Match; seats: Checkpoint['seats']; links: Map<string, Link>; timer?: ReturnType<typeof setTimeout>; expires: number; dormant?: boolean; frozenAt?: number; packing?: Promise<void>; starting?: boolean; lastTheme?: number }
export interface Transport { send(data: string): void; close(code: number, reason: string): void; readonly bufferedAmount?: number }
type Link = {
  socket: Transport; address: string; locality: string; seq: number; last: number; count: number; lastShake: number;
  rtt: number; challenge?: { nonce: string; at: number }; room?: Room; seat?: Seat; fan?: Fan; watching?: Room; geo?: { country?: string; countryName?: string };
}
export class Workshop {
  private rooms = new Map<string, Room>()
  private links = new Set<Link>()
  private recovering = new Map<string, Promise<Room | undefined>>()
  private admission = new Limit(35, 60_000)
  private upgrades = new Limit(60, 60_000)
  private eventLoop = monitorEventLoopDelay({ resolution: 20 })
  private reconnects = 0
  private started = Date.now()
  private tickSamples: number[] = []
  ready = false
  private draining = false
  private maintenance?: ReturnType<typeof setInterval>
  readonly checkpoints: Checkpoints
  readonly capacity: number
  readonly features: Features
  readonly ai: AiService
  readonly tug: FairConfig
  readonly globe = new GlobeFeed()
  private globeLimit = new Limit(30, 60_000)
  private listings = new Limit(60, 60_000)
  private replays = new Limit(90, 60_000)
  private globeSaved = 0
  constructor(checkpoints = new Checkpoints(), capacity = ROOM_CAPACITY, features: Features = readFeatures(process.env), ai: AiService = new AiService({ env: process.env })) {
    this.checkpoints = checkpoints
    this.capacity = capacity
    this.features = features
    this.ai = ai
    const comp = Number(process.env.TUG_MAX_COMP_MS)
    this.tug = { ...FAIR_DEFAULT, maxCompMs: Number.isFinite(comp) && comp > 0 ? Math.min(300, comp) : FAIR_DEFAULT.maxCompMs }
  }
  // Flags as browsers see them. Themed gifts also need a usable model path, otherwise the lobby hides the theme box.
  get advertised(): Features { return { ...this.features, themePacks: this.features.themePacks && this.ai.available } }
  enableBlobs() {
    this.checkpoints.enableBlobs()
    try { this.ai.setStore(netlifyStorage()) } catch { /* AI cache is best effort */ }
  }
  // The words bots say. It reads its lines from the AI service (model-written or canned) and never from the match draw counter.
  private context(room: Room): Context | undefined {
    const { match } = room
    const variant = match.banterId ?? '0'
    const banter: Context['banter'] = (event, who, extra) => who.personality
      ? this.ai.line(variant, who.personality, event, derivedStream(match.seed, 'banter:' + match.step + ':' + event + ':' + who.id), extra?.sound) : undefined
    const steal: Context['steal'] = (from, to) => this.emitGlobe(room, from, to)
    return { ...(this.features.aiMates && { banter }), ...(this.features.fairTug && { fair: this.tug }), ...(this.features.globe && { steal }) }
  }
  // Seats that opted in appear at their country. Everyone else, and every bot, gets a fictional town chosen from the match seed.
  private placeOf(room: Room, id: string): Place {
    const seat = Object.values(room.seats).find(row => row.player === id)
    if (seat?.place) return seat.place
    const pick = parseInt(digest(room.match.seed + ':' + id).slice(0, 8), 16)
    return FICTIONAL_CITIES[pick % FICTIONAL_CITIES.length]
  }
  private emitGlobe(room: Room, from: string, to: string) {
    const origin = this.placeOf(room, from)
    let target = this.placeOf(room, to)
    if (target.label === origin.label) target = FICTIONAL_CITIES[(FICTIONAL_CITIES.findIndex(city => city.label === origin.label) + 7) % FICTIONAL_CITIES.length]
    this.globe.push(origin, target)
  }
  // Read-only public wall. Only anonymized steals are ever sent, and never anything about a table in progress.
  canWatchGlobe(address: string) { return this.features.globe && this.ready && this.globeLimit.allow(address, Date.now()) && this.globe.viewerCount < 200 }
  attachGlobe(socket: Transport & { close(code: number, reason: string): void }) {
    const viewer: Viewer = socket
    return {
      open: () => { if (!this.globe.attach(viewer)) socket.close(1013, 'The wall is full') },
      message: (raw: unknown) => { if (typeof raw !== 'string' || raw.length > 64) { socket.close(1009, 'Read-only wall'); this.globe.detach(viewer) } },
      close: () => this.globe.detach(viewer),
    }
  }
  // A finished match as a public, read-only timeline. Unknown, malformed and expired ids all look the same.
  async replay(id: string, address: string): Promise<ReplayRecord | undefined> {
    if (!this.features.replay || !REPLAY_ID.test(id) || !this.replays.allow(address, Date.now())) return
    const live = [...this.rooms.values()].find(room => room.match.replayId === id && room.match.phase === 'results')
    const stored = live ? buildReplay(live.match, id, Date.now()) : await this.checkpoints.read('replay/' + id)
    if (!isReplayRecord(stored) || stored.id !== id || Date.now() - stored.createdAt > REPLAY_TTL) return
    return stored
  }
  async start() {
    this.eventLoop.enable()
    let timeout: ReturnType<typeof setTimeout> | undefined
    const rows = await Promise.race([
      this.checkpoints.recover(this.capacity),
      new Promise<Checkpoint[]>(resolve => { timeout = setTimeout(() => resolve([]), 1800) }),
    ])
    clearTimeout(timeout)
    for (const row of rows) this.restore(row)
    if (this.features.globe) {
      let wait: ReturnType<typeof setTimeout> | undefined
      this.globe.load(await Promise.race([this.checkpoints.read('globe/ring'), new Promise<undefined>(resolve => { wait = setTimeout(() => resolve(undefined), 800) })]))
      clearTimeout(wait)
    }
    this.ready = true
    this.startMaintenance()
  }
  private saveGlobe(now = Date.now()) {
    this.globeSaved = now
    this.globe.dirty = false
    this.checkpoints.put('globe/ring', this.globe.ring)
  }
  private startMaintenance() {
    clearInterval(this.maintenance)
    this.maintenance = setInterval(() => this.sweep(), 10_000)
    this.maintenance.unref()
  }
  canUpgrade(address: string) { return this.ready && this.links.size < SOCKET_CAPACITY && this.upgrades.allow(address, Date.now()) }
  attach(socket: Transport, address: string, locality: string, geo?: { country?: string; countryName?: string }) {
    const link: Link = { socket, address, locality, seq: 0, last: Date.now(), count: 0, lastShake: 0, rtt: 0, geo }
    this.links.add(link)
    return { open: () => { this.send(link, { type: 'READY', features: this.advertised }); this.clock(link) }, message: (raw: unknown) => this.receive(link, raw), close: () => this.detach(link) }
  }
  private send(link: Link, payload: Payload) {
    if ((link.socket.bufferedAmount ?? 0) > 128_000) {
      link.socket.close(1013, 'Please reconnect')
      return
    }
    try { link.socket.send(JSON.stringify({ ...payload, v: VERSION, seq: ++link.seq, now: Date.now() })) }
    catch { this.detach(link) }
  }
  private error(link: Link, message: string, expired?: boolean) { this.send(link, { type: 'ERROR', message, expired }) }
  private clock(link: Link) {
    link.challenge = { nonce: randomBytes(9).toString('base64url'), at: Date.now() }
    this.send(link, { type: 'CLOCK', nonce: link.challenge.nonce })
  }
  private receive(link: Link, raw: unknown) {
    if (!this.links.has(link) || !this.ready) return
    if (typeof raw !== 'string' || Buffer.byteLength(raw) > MAX_MESSAGE) {
      link.socket.close(1009, 'Message too large or unsupported')
      this.detach(link)
      return
    }
    const now = Date.now()
    if (now - link.last >= 1000) { link.last = now; link.count = 0 }
    if (++link.count > 34) {
      link.socket.close(1008, 'Message rate exceeded')
      this.detach(link)
      return
    }
    let message: ClientMessage
    try { message = ClientSchema.parse(JSON.parse(raw)) }
    catch { this.error(link, 'Invalid workshop message.'); return }
    if (message.type === 'PING') {
      this.send(link, { type: 'PONG', echo: message.echo })
      if (!link.challenge || now - link.challenge.at > 4000) this.clock(link)
      return
    }
    if (message.type === 'CLOCK_ACK') {
      if (link.challenge?.nonce === message.nonce) {
        const sample = now - link.challenge.at
        link.rtt = !link.rtt ? sample : Math.min(link.rtt + 20, sample)
        link.challenge = undefined
      }
      return
    }
    if (message.type === 'WATCH_ROOM') {
      if (link.room || link.fan) return
      if (!this.admission.allow(link.address, now)) { this.error(link, 'Workshop traffic is heavy. Try again shortly.'); return }
      void this.watch(link, message.code)
      return
    }
    if (link.fan) { this.fanMessage(link, message, now); return }
    if (message.type === 'EMOTE' || message.type === 'PREDICT') return // only spectators use these
    if (message.type === 'JOIN_ROOM' || message.type === 'RECONNECT') {
      if (link.room) return
      if (!this.admission.allow(link.address, now)) { this.error(link, 'Workshop traffic is heavy. Try again shortly.'); return }
      if (message.type === 'JOIN_ROOM') void this.join(link, message)
      else void this.reconnect(link, message)
      return
    }
    const { room, seat } = link
    if (!room || !seat || room.links.get(seat.player) !== link) { this.error(link, 'Join a table first.'); return }
    if (seat.actions.includes(message.id)) return
    if (message.type === 'SHAKE_GIFT' && now - link.lastShake < 105) return
    seat.actions.push(message.id)
    if (seat.actions.length > TOKEN_ACTIONS) seat.actions.shift()
    if (message.type === 'LEAVE_ROOM') { link.socket.close(1000, 'Left the table'); this.detach(link); return }
    if (message.type === 'PLAYER_READY') {
      if (room.match.mode !== 'private' || room.match.players[0]?.id !== seat.player || room.match.phase !== 'lobby') {
        this.error(link, 'Only the host can start this table.')
        return
      }
      if (room.starting) return
      if (!room.packing) { startMatch(room.match, now); this.commit(room); return }
      // A themed pack is still being written. Wait for it, but never longer than the model timeout.
      room.starting = true
      let timer: ReturnType<typeof setTimeout> | undefined
      void Promise.race([room.packing, new Promise<void>(resolve => { timer = setTimeout(resolve, this.ai.timeoutMs) })]).finally(() => {
        clearTimeout(timer)
        room.starting = false
        if (room.match.phase !== 'lobby' || this.draining || this.rooms.get(room.match.code) !== room) return
        if (room.match.theme?.status === 'pending') room.match.theme = { ...room.match.theme, status: 'fallback' }
        startMatch(room.match, Date.now())
        this.commit(room)
      })
      return
    }
    if (message.type === 'SET_THEME') { this.setTheme(link, room, seat, message.theme, now); return }
    const result = applyMove(room.match, seat.player, message, now, link.rtt / 2, this.context(room))
    if (message.type === 'SHAKE_GIFT') link.lastShake = now
    if (result.error && message.type !== 'BATTLE_INPUT') this.error(link, result.error)
    if (result.cue) {
      // The cue goes only to the shaking seat. Without the acoustics flag it is the legacy cue.
      const { acoustic, ...legacy } = result.cue
      this.send(link, { type: 'GIFT_SOUND_CUE', cue: this.features.acoustics ? { ...legacy, ...(acoustic && { acoustic }) } : legacy })
    }
    if (result.changed) this.commit(room)
  }
  private setTheme(link: Link, room: Room, seat: Seat, raw: string, now: number) {
    const { match } = room
    if (!this.advertised.themePacks) { this.error(link, 'Themed gifts are not available right now.'); return }
    if (match.mode !== 'private' || match.phase !== 'lobby' || match.players[0]?.id !== seat.player) {
      this.error(link, 'Only the host can set a theme before the table starts.')
      return
    }
    if (now - (room.lastTheme ?? 0) < 2000) { this.error(link, 'Give the workshop a moment between themes.'); return }
    room.lastTheme = now
    const text = cleanTheme(raw)
    if (!text) { match.theme = undefined; match.pack = undefined; room.packing = undefined; this.commit(room); return }
    match.theme = { text, status: 'pending' }
    match.pack = undefined
    this.commit(room)
    const job: Promise<void> = this.ai.themePack(match.code, link.address, text).then(result => {
      if (match.phase !== 'lobby' || match.theme?.text !== text || this.draining) return
      if (result.status === 'ready') { match.pack = result.pack; match.theme = { text, status: 'ready' } }
      else {
        match.theme = { text, status: 'fallback' }
        const host = room.links.get(seat.player)
        if (host) this.error(host, result.reason)
      }
      this.commit(room)
    }).catch(() => {
      if (match.theme?.text === text) { match.theme = { text, status: 'fallback' }; this.commit(room) }
    }).finally(() => { if (room.packing === job) room.packing = undefined })
    room.packing = job
  }
  // ---- Crowd mode. Spectators are links in room.crowd, never in room.links, and nothing they send reaches the match engine. ----
  get spectatorCap() { return Math.max(1, Math.min(500, Number(process.env.SPECTATOR_CAP) || SPECTATOR_CAP)) }
  private async watch(link: Link, code: string) {
    const room = await this.lookup(code)
    if (!this.links.has(link) || !this.ready || link.room || link.fan) return
    if (!this.features.crowd || !room || !['public', 'private'].includes(room.match.mode)) { this.error(link, 'This table cannot be watched.'); return }
    const crowd = room.crowd ??= { fans: new Set(), pending: {}, energy: 0, predictions: new Map() }
    if (crowd.fans.size >= this.spectatorCap) { this.error(link, 'This table is full of fans. Try again in a moment.'); return }
    const fan: Fan = { id: randomBytes(6).toString('base64url'), name: 'Fan ' + randomInt(100, 1000), points: 0, lastEmote: 0 }
    link.fan = fan
    link.watching = room
    crowd.fans.add(link)
    this.send(link, { type: 'WATCHING', code: room.match.code, id: fan.id, name: fan.name, fans: crowd.fans.size })
    this.send(link, { type: 'ROOM_STATE', room: snapshot(room.match, '', Date.now()) }) // the public view: nothing private
    this.send(link, { type: 'CROWD_BOARD', board: this.board(room), points: 0 })
  }
  private board(room: Room) {
    return [...(room.crowd?.fans ?? [])].map(link => link.fan!).filter(fan => fan.points > 0).sort((a, b) => b.points - a.points).slice(0, 5).map(({ name, points }) => ({ name, points }))
  }
  private fanMessage(link: Link, message: ClientMessage, now: number) {
    const room = link.watching!
    const fan = link.fan!
    if (message.type === 'LEAVE_ROOM') { link.socket.close(1000, 'Left the table'); this.detach(link); return }
    if (message.type === 'EMOTE') {
      if (now - fan.lastEmote < EMOTE_GAP_MS) return // dropped, never queued
      fan.lastEmote = now
      const crowd = room.crowd!
      crowd.pending[message.emote] = (crowd.pending[message.emote] ?? 0) + 1
      crowd.timer ??= setTimeout(() => this.flushCrowd(room), FLUSH_MS)
      return
    }
    if (message.type === 'PREDICT') {
      const { match } = room
      const battle = match.battle
      if (match.phase !== 'battle' || !battle || message.step !== match.step || now > battle.start + 750) { this.error(link, 'Predictions for this tug are closed.'); return }
      room.crowd!.predictions.set(fan.id, { step: match.step, side: message.side })
    }
  }
  // One broadcast per table per flush, however many emotes arrived. A socket that is behind simply misses it.
  private flushCrowd(room: Room) {
    const crowd = room.crowd
    if (!crowd) return
    crowd.timer = undefined
    const counts = crowd.pending
    crowd.pending = {}
    const total = Object.values(counts).reduce((sum, n) => sum + (n ?? 0), 0)
    if (!total) return
    crowd.energy = Math.min(1, crowd.energy * .6 + total * .06)
    const text = JSON.stringify({ type: 'CROWD', counts, energy: Math.round(crowd.energy * 100) / 100, fans: crowd.fans.size, v: VERSION, seq: 0, now: Date.now() })
    for (const link of [...room.links.values(), ...crowd.fans]) {
      if ((link.socket.bufferedAmount ?? 0) > 16_000) continue
      try { link.socket.send(text.replace('"seq":0', '"seq":' + ++link.seq)) } catch { this.detach(link) }
    }
  }
  private resolvePredictions(room: Room, step: number) {
    const crowd = room.crowd
    if (!crowd?.predictions.size) return
    const last = room.match.timeline?.at(-1)
    const winner: Side | undefined = last?.t === 'battle' ? (last.winner === last.attacker ? 'attacker' : 'defender') : undefined
    for (const link of crowd.fans) {
      const guess = crowd.predictions.get(link.fan!.id)
      if (!guess || guess.step !== step || !winner) continue
      const correct = guess.side === winner
      if (correct) link.fan!.points += PREDICTION_POINTS
      this.send(link, { type: 'PREDICT_RESULT', step, side: guess.side, correct, gained: correct ? PREDICTION_POINTS : 0, points: link.fan!.points })
    }
    crowd.predictions.clear()
    const board = this.board(room)
    for (const link of crowd.fans) this.send(link, { type: 'CROWD_BOARD', board, points: link.fan!.points })
  }
  // Public tables that can be watched: codes and counts only. No names, no gifts.
  publicTables(address: string) {
    if (!this.features.crowd || !this.listings.allow(address, Date.now())) return []
    return [...this.rooms.values()].filter(room => room.match.mode === 'public' && !room.dormant).slice(0, 20)
      .map(room => ({ code: room.match.code, phase: room.match.phase, round: room.match.round, players: room.links.size, fans: room.crowd?.fans.size ?? 0 }))
  }
  private makeRoom(mode: Mode) {
    let code: string
    do { code = Array.from({ length: 5 }, () => codeChars[randomInt(codeChars.length)]).join('') } while (this.rooms.has(code))
    const room: Room = { match: createMatch(code, mode, randomBytes(24).toString('hex')), seats: {}, links: new Map(), expires: Date.now() + TTL }
    if (this.features.aiMates) {
      room.match.banterId = String(parseInt(room.match.seed.slice(0, 4), 16) % BANTER_VARIANTS)
      void this.ai.prepareBanter(code, room.match.banterId).catch(() => {})
    }
    this.rooms.set(code, room)
    return room
  }
  private async join(link: Link, message: Extract<ClientMessage, { type: 'JOIN_ROOM' }>) {
    const { mode, code } = message
    let room = code && mode === 'private' ? await this.lookup(code) : mode === 'public'
      ? [...this.rooms.values()].find(r => !r.dormant && r.match.mode === 'public' && r.match.phase === 'lobby' && r.match.players.length < 4)
      : undefined
    if (!this.links.has(link) || !this.ready || link.room) return
    if (code && (!room || room.match.mode !== 'private' || room.match.phase !== 'lobby' || room.match.players.length >= 4)) {
      this.error(link, 'This invitation is closed or the table is full.')
      return
    }
    if (!room && this.rooms.size >= this.capacity) { this.error(link, 'Every table is taken. Try again in a moment.'); return }
    room ??= this.makeRoom(mode)
    const token = randomBytes(32).toString('base64url')
    const player = randomBytes(9).toString('base64url')
    const name = cleanName(message.name) || names[randomInt(names.length)] + ' ' + randomInt(10, 100)
    const destination = (message.location && link.locality) || destinations[randomInt(destinations.length)]
    // The same optional consent that puts a city on the private gift tag lets the globe show this seat's country, at its centroid.
    const place = message.location && link.geo?.country ? placeFor(link.geo.countryName || '', link.geo.country) : undefined
    const seat: Seat = { player, destination, actions: [], ...(place && { place }) }
    room.seats[digest(token)] = seat
    room.match.players.push({ id: player, name, connected: true, steals: 0 })
    this.bind(link, room, seat, token)
    if (mode === 'quick' || (mode === 'public' && room.match.players.length === 4)) startMatch(room.match, Date.now())
    else if (mode === 'public' && !room.match.deadline) room.match.deadline = Date.now() + PUBLIC_WAIT
    this.commit(room)
  }
  private restore(row: Checkpoint) {
    if (this.rooms.has(row.match.code)) return this.rooms.get(row.match.code)
    if (this.rooms.size >= this.capacity || row.expires <= Date.now()) return
    const room: Room = { ...row, links: new Map() }
    for (const player of room.match.players) if (!player.personality) player.connected = false
    if (room.match.theme?.status === 'pending') room.match.theme = { ...room.match.theme, status: 'fallback' }
    this.rooms.set(room.match.code, room)
    room.dormant = true
    return room
  }
  private async lookup(code: string) {
    const room = this.rooms.get(code)
    if (room && !room.dormant) return room
    let loading = this.recovering.get(code)
    if (!loading) {
      loading = this.checkpoints.find(code).then(row => {
        if (this.draining) return
        const current = this.rooms.get(code)
        if (current && !current.dormant) return current
        if (!row) return current
        if (current) this.rooms.delete(code)
        return this.restore(row)
      }).finally(() => { this.recovering.delete(code) })
      this.recovering.set(code, loading)
    }
    return loading
  }
  private async reconnect(link: Link, message: Extract<ClientMessage, { type: 'RECONNECT' }>) {
    const room = await this.lookup(message.code)
    if (!this.links.has(link) || !this.ready || link.room) return
    const seat = room?.seats[digest(message.token)]
    if (!room || !seat) { this.error(link, 'This seat has expired. Return to the workshop for a new table.', true); return }
    const previous = room.links.get(seat.player)
    this.bind(link, room, seat, message.token)
    if (previous && previous !== link) { previous.socket.close(1000, 'Seat reclaimed'); this.detach(previous) }
    room.match.players.find(p => p.id === seat.player)!.connected = true
    this.reconnects++
    this.commit(room)
  }
  // A table restored after a restart resumes where it stopped: the time it spent frozen is added to every deadline.
  private thaw(room: Room) {
    const { frozenAt } = room
    room.frozenAt = undefined
    if (!frozenAt || !this.features.resilience) return
    const shift = Math.min(TTL, Math.max(0, Date.now() - frozenAt))
    shiftMatch(room.match, shift)
    room.expires += shift
  }
  private bind(link: Link, room: Room, seat: Seat, token: string) {
    if (room.dormant) this.thaw(room)
    room.dormant = false
    link.room = room
    link.seat = seat
    room.links.set(seat.player, link)
    this.send(link, { type: 'SESSION', code: room.match.code, player: seat.player, token, destination: seat.destination })
  }
  private detach(link: Link) {
    if (!this.links.delete(link)) return
    if (link.fan && link.watching?.crowd) { link.watching.crowd.fans.delete(link); link.watching.crowd.predictions.delete(link.fan.id); return }
    const { room, seat } = link
    if (!room || !seat || room.links.get(seat.player) !== link) return
    room.links.delete(seat.player)
    if (this.draining || room.dormant) return
    const player = room.match.players.find(p => p.id === seat.player)!
    player.connected = false
    if (room.match.actor === player.id && (room.match.phase === 'turn' || room.match.phase === 'replacement')) {
      room.match.botAt = Math.max(room.match.botAt, Date.now() + 1600)
    }
    this.commit(room)
  }
  private broadcast(room: Room) {
    const now = Date.now()
    for (const [player, link] of room.links) this.send(link, { type: 'ROOM_STATE', room: snapshot(room.match, player, now) })
    if (room.crowd?.fans.size) {
      const view = snapshot(room.match, '', now) // spectators get the public view only
      for (const fan of room.crowd.fans) this.send(fan, { type: 'ROOM_STATE', room: view })
    }
  }
  private row(room: Room): Checkpoint { return { schema: 1, match: room.match, seats: room.seats, expires: room.expires, ...(room.frozenAt && { frozenAt: room.frozenAt }) } }
  private commit(room: Room) {
    room.expires = Date.now() + (room.match.phase === 'results' ? 4 * 60_000 : TTL)
    this.checkpoints.save(this.row(room))
    this.broadcast(room)
    this.schedule(room)
  }
  private schedule(room: Room) {
    clearTimeout(room.timer)
    if (this.draining || room.dormant) return
    const now = Date.now()
    const wake = nextWake(room.match, now)
    if (wake) room.timer = setTimeout(() => this.tick(room), Math.max(0, wake - now))
  }
  private tick(room: Room) {
    if (this.draining || this.rooms.get(room.match.code) !== room) return
    const now = Date.now()
    const { match } = room
    const { step, phase } = match
    if (phase === 'lobby') {
      if (room.links.size) startMatch(match, now)
      else match.deadline = 0
    } else advance(match, now, this.context(room))
    if (phase === 'battle') {
      this.tickSamples.push(now)
      if (this.tickSamples.length > 2048) this.tickSamples.shift()
    }
    if (phase === 'battle' && match.phase !== 'battle') this.resolvePredictions(room, step)
    if (step !== match.step) {
      if (match.phase === 'results') {
        const players = publicPlayers(match)
        if (this.features.replay && !match.replayId) {
          match.replayId = randomBytes(12).toString('base64url')
          this.checkpoints.put('replay/' + match.replayId, buildReplay(match, match.replayId, Date.now()))
        }
        this.checkpoints.archive(this.row(room), { winners: match.winners, players }, { matches: 1, humans: players.filter(p => !p.bot).length, steals: players.reduce((n, p) => n + p.steals, 0) })
      }
      this.commit(room)
      return
    }
    if (match.battle) {
      for (const link of [...room.links.values(), ...(room.crowd?.fans ?? [])]) this.send(link, { type: 'BATTLE_STATE', step, tension: match.battle.tension })
    } else if (phase !== 'lobby') {
      this.checkpoints.save(this.row(room))
      this.broadcast(room)
    }
    this.schedule(room)
  }
  private sweep() {
    const now = Date.now()
    if (this.globe.dirty && now - this.globeSaved > 30_000) this.saveGlobe(now)
    this.admission.clean(now)
    this.upgrades.clean(now)
    for (const link of this.links) if (!link.room && now - link.last > 28_000) { link.socket.close(1008, 'Join session idle'); this.detach(link) }
    for (const [code, room] of this.rooms) {
      if (room.expires > now) continue
      clearTimeout(room.timer)
      clearTimeout(room.crowd?.timer)
      this.rooms.delete(code)
      this.checkpoints.remove(code)
      for (const link of [...room.links.values(), ...(room.crowd?.fans ?? [])]) { link.socket.close(1001, 'Table expired'); this.detach(link) }
    }
  }
  metrics(): Metrics {
    const now = Date.now()
    const rooms = [...this.rooms.values()]
    const battles = rooms.filter(room => room.match.phase === 'battle').length
    this.tickSamples = this.tickSamples.filter(value => now - value <= 1000)
    return {
      uptime: now - this.started, rooms: rooms.length, capacity: this.capacity, sockets: this.links.size,
      players: rooms.reduce((count, room) => count + room.links.size, 0), battles, tickHz: battles ? Math.round(this.tickSamples.length / battles) : 0,
      eventLoopMs: Number.isFinite(this.eventLoop.mean) ? Math.round(this.eventLoop.mean / 100000) / 10 : 0,
      eventLoopUse: Math.round(performance.eventLoopUtilization().utilization * 1000) / 10,
      heapMb: Math.round(process.memoryUsage().heapUsed / 1048576), pending: this.checkpoints.pending,
      reconnects: this.reconnects, persistence: this.checkpoints.status,
    }
  }
  health() {
    const m = this.metrics()
    return {
      utilization: { rooms: m.rooms / m.capacity, sockets: m.sockets / SOCKET_CAPACITY, snapshot_queue: Math.min(1, m.pending / 512) },
      namedMetrics: { rooms: m.rooms, battles: m.battles, connected_websockets: m.sockets, pending_writes: m.pending, battle_target_hz: 1000 / TICK_MS, heap_mb: m.heapMb },
    }
  }
  // Demo only: runs the real shutdown path (freeze, checkpoint, notify, close with 1012) without exiting the process,
  // then brings the workshop back with every table dormant, exactly as a freshly started process would find them.
  async gracefulRestart(holdMs = 0) {
    const tables = this.rooms.size
    await this.shutdown()
    for (const link of [...this.links]) this.links.delete(link)
    for (const room of this.rooms.values()) {
      room.links.clear()
      clearTimeout(room.crowd?.timer)
      room.crowd = undefined // spectators are ephemeral: they reconnect and watch again
      room.dormant = true
      for (const player of room.match.players) if (!player.personality) player.connected = false
    }
    if (holdMs > 0) await new Promise(resolve => setTimeout(resolve, Math.min(15_000, holdMs)))
    this.draining = false
    this.eventLoop.enable()
    this.ready = true
    this.startMaintenance()
    return { tables, heldMs: Math.min(15_000, Math.max(0, holdMs)) }
  }
  async shutdown() {
    this.ready = false
    this.draining = true
    clearInterval(this.maintenance)
    this.eventLoop.disable()
    const frozenAt = Date.now()
    if (this.globe.dirty) this.saveGlobe(frozenAt)
    for (const room of this.rooms.values()) {
      clearTimeout(room.timer)
      clearTimeout(room.crowd?.timer)
      if (!room.dormant) {
        if (this.features.resilience) room.frozenAt = frozenAt
        this.checkpoints.save(this.row(room))
      }
    }
    for (const link of this.links) this.send(link, { type: 'SERVER_RESTARTING' })
    const draining = this.checkpoints.drain()
    let timeout: ReturnType<typeof setTimeout> | undefined
    await Promise.race([draining, new Promise<void>(resolve => { timeout = setTimeout(resolve, 1800) })])
    clearTimeout(timeout)
    for (const link of this.links) link.socket.close(1012, 'Workshop restarting')
    await draining
  }
}
