import type { AcousticSignature } from './acoustics.ts'
import type { Features } from './features.ts'
import type { BoardRow, CrowdCounts, Side } from './crowd.ts'
export type { ClientMessage, SendMessage } from './client-schema.ts'

export const VERSION = 1
export const MAX_MESSAGE = 2048
export const MODES = ['quick', 'public', 'private'] as const
export type Mode = typeof MODES[number]
export type Phase = 'lobby' | 'turn' | 'battle' | 'replacement' | 'reveal' | 'round-end' | 'results'
export type Model = 'watch' | 'crystal' | 'music' | 'bell' | 'coins' | 'perfume' | 'candy' | 'toy' | 'mug' | 'socks' | 'tin' | 'coal'
export type Treasure = { name: string; value: number; rarity: 'Heirloom' | 'Curio' | 'Everyday' | 'Bah humbug'; model: Model }
export type GiftView = { id: string; style: number; slot: number; owner?: string; treasure?: Treasure; contests: number }
export type PlayerView = { id: string; name: string; bot: boolean; connected: boolean; assisted: boolean; seat: number; steals: number; score: number; inventory: Treasure[] }
export type BattleView = { gift: string; attacker: string; defender: string; start: number; end: number; targets: number[]; tension: number; speeds?: number[] }
export type GameEvent = { kind: 'reveal' | 'steal' | 'defend' | 'round' | 'reaction' | 'banter'; text: string; at: number }
export type HeistView = { attacker: string; defender: string; gift: string; value: number; margin: number; stolen: boolean }
export type ThemeView = { text: string; status: 'pending' | 'ready' | 'fallback' }
export type RoomView = {
  code: string; mode: Mode; phase: Phase; step: number; round: number; at: number; deadline: number;
  host?: string; actor?: string; players: PlayerView[]; gifts: GiftView[]; inspected: string[];
  battle?: BattleView; reveal?: { gift: string; player: string; at: number; until: number };
  order: string[]; events: GameEvent[]; winners: string[]; theme?: ThemeView; replay?: string; heist?: HeistView;
}
export type SoundCue = { gift: string; clue: string; inertia: number; intensity?: number; acoustic?: AcousticSignature; hits: Array<{ delay: number; hz: number; tail: number; tone: number; lowpass: number; gain: number; sweep: number }>; pan: number }
export type Metrics = { uptime: number; rooms: number; capacity: number; sockets: number; players: number; battles: number; tickHz: number; eventLoopMs: number; eventLoopUse: number; heapMb: number; pending: number; persistence: string; reconnects: number }
export type Payload =
  | { type: 'ROOM_STATE'; room: RoomView }
  | { type: 'SESSION'; code: string; token: string; player: string; destination: string }
  | { type: 'GIFT_SOUND_CUE'; cue: SoundCue }
  | { type: 'BATTLE_STATE'; step: number; tension: number }
  | { type: 'PONG'; echo: number }
  | { type: 'CLOCK'; nonce: string }
  | { type: 'READY'; features?: Features }
  | { type: 'SERVER_RESTARTING' }
  | { type: 'WATCHING'; code: string; id: string; name: string; fans: number }
  | { type: 'CROWD'; counts: CrowdCounts; energy: number; fans: number }
  | { type: 'CROWD_BOARD'; board: BoardRow[]; points: number }
  | { type: 'PREDICT_RESULT'; step: number; side: Side; correct: boolean; gained: number; points: number }
  | { type: 'ERROR'; message: string; expired?: boolean }
export type ServerMessage = Payload & { v: 1; seq: number; now: number }

export const BEAT_MS = 750
export const BATTLE_MS = 3000
export const TARGET_WIDTH = .20
export const MAX_INSPECTIONS = 2
export const ROUNDS = 2
export const SOCKET_PATH = '/api/socket'
