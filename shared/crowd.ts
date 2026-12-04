// Crowd mode: spectators watch a table, send emotes and predict tugs. They never touch the game: no spectator message reaches the engine.
export const EMOTES = ['cheer', 'gasp', 'laugh', 'fire', 'clap', 'heart', 'snow', 'bell'] as const
export type Emote = typeof EMOTES[number]
export const EMOTE_GLYPH: Record<Emote, string> = { cheer: '🎉', gasp: '😮', laugh: '😂', fire: '🔥', clap: '👏', heart: '❤️', snow: '❄️', bell: '🔔' }
export const EMOTE_COLOR: Record<Emote, string> = { cheer: '#ffd27a', gasp: '#9fd4ff', laugh: '#ffb36b', fire: '#ff6b3d', clap: '#f2e1b6', heart: '#ff6b8a', snow: '#dff4ff', bell: '#ffe08a' }
export type CrowdCounts = Partial<Record<Emote, number>>
export type BoardRow = { name: string; points: number }
export type Side = 'attacker' | 'defender'
export const SPECTATOR_CAP = 100
export const FLUSH_MS = 250 // emotes are coalesced into one broadcast per table per flush
export const EMOTE_GAP_MS = 500 // at most 2 emotes per second per socket
export const PREDICTION_POINTS = 10
