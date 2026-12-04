import { createHash, randomBytes, randomInt } from 'node:crypto'
import { monitorEventLoopDelay, performance } from 'node:perf_hooks'
import { MAX_MESSAGE, VERSION, type ClientMessage, type Metrics, type Mode, type Payload } from '../../shared/protocol.ts'
import { ClientSchema } from '../../shared/client-schema.ts'
import { readFeatures, type Features } from '../../shared/features.ts'
import { applyMove, advance, createMatch, nextWake, publicPlayers, snapshot, startMatch, type Match } from '../game/match.ts'
import { TICK_MS } from '../battles/timing.ts'
import { Checkpoints, type Checkpoint } from '../persistence/checkpoints.ts'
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
type Room = { match: Match; seats: Checkpoint['seats']; links: Map<string, Link>; timer?: ReturnType<typeof setTimeout>; expires: number; dormant?: boolean }
export interface Transport { send(data: string): void; close(code: number, reason: string): void; readonly bufferedAmount?: number }
type Link = {
  socket: Transport; address: string; locality: string; seq: number; last: number; count: number; lastShake: number;
  rtt: number; challenge?: { nonce: string; at: number }; room?: Room; seat?: Seat;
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
  constructor(checkpoints = new Checkpoints(), capacity = ROOM_CAPACITY, features: Features = readFeatures(process.env)) {
    this.checkpoints = checkpoints
    this.capacity = capacity
    this.features = features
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
    this.ready = true
    this.maintenance = setInterval(() => this.sweep(), 10_000)
    this.maintenance.unref()
  }
  canUpgrade(address: string) { return this.ready && this.links.size < SOCKET_CAPACITY && this.upgrades.allow(address, Date.now()) }
  attach(socket: Transport, address: string, locality: string) {
    const link: Link = { socket, address, locality, seq: 0, last: Date.now(), count: 0, lastShake: 0, rtt: 0 }
    this.links.add(link)
    return { open: () => { this.send(link, { type: 'READY', features: this.features }); this.clock(link) }, message: (raw: unknown) => this.receive(link, raw), close: () => this.detach(link) }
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
      if (room.match.mode !== 'private' || room.match.players[0]?.id !== seat.player || !startMatch(room.match, now)) {
        this.error(link, 'Only the host can start this table.')
        return
      }
      this.commit(room)
      return
    }
    const result = applyMove(room.match, seat.player, message, now, link.rtt / 2)
    if (message.type === 'SHAKE_GIFT') link.lastShake = now
    if (result.error && message.type !== 'BATTLE_INPUT') this.error(link, result.error)
    if (result.cue) {
      // The cue goes only to the shaking seat. Without the acoustics flag it is the legacy cue.
      const { acoustic, ...legacy } = result.cue
      this.send(link, { type: 'GIFT_SOUND_CUE', cue: this.features.acoustics ? { ...legacy, ...(acoustic && { acoustic }) } : legacy })
    }
    if (result.changed) this.commit(room)
  }
  private makeRoom(mode: Mode) {
    let code: string
    do { code = Array.from({ length: 5 }, () => codeChars[randomInt(codeChars.length)]).join('') } while (this.rooms.has(code))
    const room: Room = { match: createMatch(code, mode, randomBytes(24).toString('hex')), seats: {}, links: new Map(), expires: Date.now() + TTL }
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
    const seat: Seat = { player, destination, actions: [] }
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
  private bind(link: Link, room: Room, seat: Seat, token: string) {
    room.dormant = false
    link.room = room
    link.seat = seat
    room.links.set(seat.player, link)
    this.send(link, { type: 'SESSION', code: room.match.code, player: seat.player, token, destination: seat.destination })
  }
  private detach(link: Link) {
    if (!this.links.delete(link)) return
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
  }
  private row(room: Room): Checkpoint { return { schema: 1, match: room.match, seats: room.seats, expires: room.expires } }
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
    } else advance(match, now)
    if (phase === 'battle') {
      this.tickSamples.push(now)
      if (this.tickSamples.length > 2048) this.tickSamples.shift()
    }
    if (step !== match.step) {
      if (match.phase === 'results') {
        const players = publicPlayers(match)
        this.checkpoints.archive(this.row(room), { winners: match.winners, players }, { matches: 1, humans: players.filter(p => !p.bot).length, steals: players.reduce((n, p) => n + p.steals, 0) })
      }
      this.commit(room)
      return
    }
    if (match.battle) {
      for (const link of room.links.values()) this.send(link, { type: 'BATTLE_STATE', step, tension: match.battle.tension })
    } else if (phase !== 'lobby') {
      this.checkpoints.save(this.row(room))
      this.broadcast(room)
    }
    this.schedule(room)
  }
  private sweep() {
    const now = Date.now()
    this.admission.clean(now)
    this.upgrades.clean(now)
    for (const link of this.links) if (!link.room && now - link.last > 28_000) { link.socket.close(1008, 'Join session idle'); this.detach(link) }
    for (const [code, room] of this.rooms) {
      if (room.expires > now) continue
      clearTimeout(room.timer)
      this.rooms.delete(code)
      this.checkpoints.remove(code)
      for (const link of room.links.values()) { link.socket.close(1001, 'Table expired'); this.detach(link) }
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
  async shutdown() {
    this.ready = false
    this.draining = true
    clearInterval(this.maintenance)
    this.eventLoop.disable()
    for (const room of this.rooms.values()) {
      clearTimeout(room.timer)
      if (!room.dormant) this.checkpoints.save(this.row(room))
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
