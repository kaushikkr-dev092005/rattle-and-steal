import { z } from 'zod'
import { MODES, VERSION } from './protocol.ts'
import { EMOTES } from './crowd.ts'

const action = { v: z.literal(VERSION), id: z.string().min(1).max(64) }
const move = { ...action, step: z.number().int().nonnegative(), gift: z.string().regex(/^[12]-[0-4]$/) }
const code = z.string().regex(/^[A-Z0-9]{5}$/)
export const ClientSchema = z.discriminatedUnion('type', [
  z.strictObject({ ...action, type: z.literal('JOIN_ROOM'), mode: z.enum(MODES), code: code.optional(), name: z.string().max(48).optional(), location: z.boolean().optional() }),
  z.strictObject({ ...action, type: z.literal('RECONNECT'), code, token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }),
  z.strictObject({ ...action, type: z.literal('PLAYER_READY') }),
  z.strictObject({ ...action, type: z.literal('SET_THEME'), theme: z.string().max(40) }),
  z.strictObject({ ...action, type: z.literal('WATCH_ROOM'), code }),
  z.strictObject({ ...action, type: z.literal('EMOTE'), emote: z.enum(EMOTES) }),
  z.strictObject({ ...action, type: z.literal('PREDICT'), step: z.number().int().nonnegative(), side: z.enum(['attacker', 'defender']) }),
  z.strictObject({ ...action, type: z.literal('LEAVE_ROOM') }),
  z.strictObject({ ...move, type: z.literal('INSPECT_GIFT') }),
  z.strictObject({ ...move, type: z.literal('SHAKE_GIFT'), intensity: z.number().min(0).max(1), pan: z.number().min(-1).max(1), seq: z.number().int().min(0).max(0xffffffff).optional() }),
  z.strictObject({ ...move, type: z.literal('SELECT_GIFT') }),
  z.strictObject({ ...move, type: z.literal('REQUEST_STEAL') }),
  z.strictObject({ ...action, type: z.literal('BATTLE_INPUT'), step: z.number().int().nonnegative(), ts: z.number().finite().optional() }),
  z.strictObject({ ...action, type: z.literal('PING'), echo: z.number().finite() }),
  z.strictObject({ ...action, type: z.literal('CLOCK_ACK'), nonce: z.string().max(48) }),
])
export type ClientMessage = z.infer<typeof ClientSchema>
type WithoutEnvelope<T> = T extends ClientMessage ? Omit<T, 'v' | 'id'> : never
export type SendMessage = WithoutEnvelope<ClientMessage>
