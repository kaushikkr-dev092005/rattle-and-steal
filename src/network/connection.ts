import { SOCKET_PATH, VERSION, type BattleView, type SendMessage, type ServerMessage } from '../../shared/protocol.ts'
import { emptyCrowd, useWorkshop, type Session } from '../store/workshop.ts'
import { audio } from '../audio/engine.ts'
import type { CrowdCounts } from '../../shared/crowd.ts'
import { sanitizeFeatures } from '../../shared/features.ts'
import { clockSample, estimateClock, MIN_SYNC_SAMPLES, SYNC_BURST, SYNC_INTERVAL_MS, type ClockSample } from '../../shared/clock.ts'
import { vibrateForCue } from '../game/phoneShake.ts'

const storageKey = 'rattle-seat-v1'
type Join = Extract<SendMessage, { type: 'JOIN_ROOM' | 'WATCH_ROOM' }>
// Emote bursts waiting to be drawn as particles in the 3D scene. The scene drains this every frame.
export const crowdLive = { bursts: [] as Array<{ counts: CrowdCounts; at: number }> }
const state = useWorkshop.getState
const update = useWorkshop.setState
export const live = { clockOffset: 0, tension: 0, battleStep: -1, inertia: .5, rtt: 0, jitter: 0, samples: 0 }
// Sub-millisecond client clock. Offsets are measured against it, so the same clock must be used to read server time.
export const clientNow = () => performance.timeOrigin + performance.now()
export function serverNow() { return clientNow() + live.clockOffset }
// A press is stamped with the player's best estimate of server time, once enough clock samples have arrived.
export const pressStamp = () => state().features.fairTug && live.samples >= MIN_SYNC_SAMPLES ? Math.round(serverNow() * 10) / 10 : undefined
function readSession(): Session | undefined {
  try { return JSON.parse(sessionStorage.getItem(storageKey) ?? 'null') ?? undefined } catch { return undefined }
}
function storeSession(session?: Session) {
  try { session ? sessionStorage.setItem(storageKey, JSON.stringify(session)) : sessionStorage.removeItem(storageKey) } catch { /* private browsing */ }
}
class Connection {
  private socket?: WebSocket
  private wanted?: Join
  private retries = 0
  private retryTimer?: number
  private timeout?: number
  private heartbeat?: number
  private lastReply = 0
  private sequence = 0
  private lastBattle?: BattleView
  private syncTimer?: number
  private samples: ClockSample[] = []
  private pings = new Map<number, number>()
  restore() {
    const session = readSession()
    if (session) { update({ session }); this.connect() }
  }
  join(message: Join) {
    audio.unlock()
    this.leave()
    this.wanted = message
    this.connect()
  }
  watch(code: string) {
    audio.unlock()
    this.leave()
    this.wanted = { type: 'WATCH_ROOM', code }
    this.connect()
  }
  retry() {
    if (!this.wanted && !state().session) return
    this.retries = 0
    this.connect()
  }
  canRetry() { return !!this.wanted || !!state().session }
  leave() {
    if (this.socket?.readyState === WebSocket.OPEN && state().session) this.send({ type: 'LEAVE_ROOM' })
    this.close()
    this.wanted = undefined
    this.retries = 0
    this.lastBattle = undefined
    storeSession()
    crowdLive.bursts.length = 0
    update({ status: 'idle', room: undefined, session: undefined, error: undefined, clue: undefined, restarting: false, watching: undefined, crowd: emptyCrowd })
  }
  private close() {
    clearInterval(this.heartbeat)
    clearInterval(this.syncTimer)
    clearTimeout(this.retryTimer)
    clearTimeout(this.timeout)
    const old = this.socket
    this.socket = undefined
    old?.close()
  }
  private connect() {
    this.close()
    this.sequence = 0
    const socket = this.socket = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + SOCKET_PATH)
    update({ status: state().room || this.retries ? 'retrying' : 'dialing', error: undefined })
    this.timeout = window.setTimeout(() => this.lost(socket), 24_000)
    socket.onmessage = ({ data }) => {
      if (this.socket !== socket) return
      let message: ServerMessage
      try { message = JSON.parse(data) } catch { this.lost(socket); return }
      if (message.v !== VERSION || message.seq <= this.sequence) return
      this.sequence = message.seq
      this.lastReply = Date.now()
      this.receive(message)
    }
    socket.onclose = event => this.lost(socket, event.code)
    socket.onerror = () => this.lost(socket)
  }
  // Close code 1012 means the server is being replaced. The seat is checkpointed, so keep trying for about a minute with
  // exponential backoff and up to 40% jitter, resume with the stored seat token and keep the last view on screen.
  private lost(socket: WebSocket, code?: number) {
    if (this.socket !== socket) return
    this.close()
    if (!this.wanted && !state().session) return
    if (code === 1012 && state().features.resilience) update({ restarting: true })
    const patient = state().restarting
    if (this.retries >= (patient ? 16 : 5)) {
      update({ status: 'offline', restarting: false, error: 'The workshop could not be reached. Try connecting again.' })
      return
    }
    update({ status: 'retrying' })
    const base = Math.min(patient ? 4000 : 6500, 600 * 2 ** Math.min(this.retries++, 10))
    this.retryTimer = window.setTimeout(() => this.connect(), base * (1 + Math.random() * .4))
  }
  // NTP-style ping-pong: a burst of pings on connect and every 30 seconds. The lowest-RTT samples decide offset, rtt and jitter.
  private startSync() {
    clearInterval(this.syncTimer)
    this.burst()
    this.syncTimer = window.setInterval(() => this.burst(), SYNC_INTERVAL_MS)
  }
  private burst() {
    this.samples = []
    this.pings.clear()
    for (let i = 0; i < SYNC_BURST; i++) window.setTimeout(() => {
      if (this.socket?.readyState !== WebSocket.OPEN) return
      const t0 = clientNow()
      this.pings.set(t0, t0)
      this.send({ type: 'PING', echo: t0 })
    }, i * 130)
  }
  private sample(sample: ClockSample) {
    this.samples.push(sample)
    if (this.samples.length < MIN_SYNC_SAMPLES) return
    const estimate = estimateClock(this.samples)
    if (!estimate) return
    live.clockOffset = estimate.offset
    live.rtt = estimate.rtt
    live.jitter = estimate.jitter
    live.samples = estimate.samples
    update({ latency: Math.round(estimate.rtt) })
  }
  send(message: SendMessage) {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify({ ...message, v: VERSION, id: crypto.randomUUID() }))
  }
  private receive(message: ServerMessage) {
    switch (message.type) {
      case 'READY': {
        live.clockOffset = message.now - clientNow()
        live.samples = 0
        update({ status: 'joining', features: sanitizeFeatures(message.features) })
        this.startSync()
        const seat = state().session
        if (seat) this.send({ type: 'RECONNECT', code: seat.code, token: seat.token })
        else if (this.wanted) this.send(this.wanted)
        this.send({ type: 'PING', echo: Date.now() })
        this.heartbeat = window.setInterval(() => {
          if (Date.now() - this.lastReply > 16_000 && this.socket) this.lost(this.socket)
          else this.send({ type: 'PING', echo: Date.now() })
        }, 5000)
        break
      }
      case 'CLOCK': this.send({ type: 'CLOCK_ACK', nonce: message.nonce }); break
      case 'SESSION': {
        const session = { code: message.code, player: message.player, token: message.token, destination: message.destination }
        storeSession(session)
        this.retries = 0
        clearTimeout(this.timeout)
        update({ session, status: 'online', error: undefined, restarting: false })
        break
      }
      case 'PONG': {
        const sent = this.pings.get(message.echo)
        if (sent !== undefined) { this.pings.delete(message.echo); this.sample(clockSample(sent, message.now, clientNow())); break }
        const rtt = Date.now() - message.echo
        if (!state().features.fairTug) live.clockOffset = message.now - clientNow() + rtt * .5
        update({ latency: Math.round(rtt) })
        break
      }
      case 'ROOM_STATE': {
        const { room } = message
        live.battleStep = room.battle ? room.step : -1
        live.tension = room.battle?.tension ?? 0
        if (room.battle && this.lastBattle?.start !== room.battle.start) audio.play('tension')
        this.lastBattle = room.battle
        const prev = state().room
        if (room.reveal && room.reveal.at !== prev?.reveal?.at) {
          const gift = room.gifts.find(g => g.id === room.reveal?.gift)?.treasure
          audio.play(gift?.rarity === 'Heirloom' ? 'rare' : gift?.rarity === 'Bah humbug' ? 'dud' : 'reveal')
        }
        if (room.phase === 'results' && prev?.phase !== 'results') audio.play('win')
        update({ room, ...(room.step !== prev?.step ? { clue: undefined } : {}) })
        break
      }
      case 'BATTLE_STATE': if (message.step === live.battleStep) live.tension = message.tension; break
      case 'GIFT_SOUND_CUE':
        live.inertia = message.cue.inertia
        audio.cue(message.cue)
        vibrateForCue(message.cue)
        update({ clue: message.cue, clueTick: state().clueTick + 1 })
        break
      case 'WATCHING':
        this.retries = 0
        clearTimeout(this.timeout)
        update({ watching: { code: message.code, id: message.id, name: message.name }, status: 'online', error: undefined, restarting: false, crowd: { ...state().crowd, fans: message.fans } })
        break
      case 'CROWD':
        crowdLive.bursts.push({ counts: message.counts, at: performance.now() })
        if (crowdLive.bursts.length > 40) crowdLive.bursts.shift()
        update({ crowd: { ...state().crowd, energy: message.energy, fans: message.fans } })
        break
      case 'CROWD_BOARD': update({ crowd: { ...state().crowd, board: message.board, points: message.points } }); break
      case 'PREDICT_RESULT':
        update({ crowd: { ...state().crowd, points: message.points, result: { correct: message.correct, gained: message.gained, step: message.step } } })
        break
      case 'ERROR':
        if (state().watching) { update({ error: message.message }); break }
        if (message.expired || !state().session) {
          this.close()
          if (message.expired) { storeSession(); update({ session: undefined, room: undefined }); this.wanted = undefined }
          update({ error: message.message, status: 'offline' })
        } else update({ error: message.message })
        break
      case 'SERVER_RESTARTING': update({ status: 'retrying', restarting: state().features.resilience }); break
    }
  }
}
export const connection = new Connection()
