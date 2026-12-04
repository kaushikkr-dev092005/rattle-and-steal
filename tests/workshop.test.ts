import { describe, expect, it } from 'vitest'
import type { SendMessage, ServerMessage } from '../shared/protocol.ts'
import { Checkpoints, type Storage } from '../server/persistence/checkpoints.ts'
import { Workshop } from '../server/rooms/workshop.ts'
import { cleanName, Limit, sameOrigin } from '../server/security/admission.ts'

function transport(service: Workshop, address: string, locality = '') {
  const received: ServerMessage[] = []
  let code = 0
  let nextId = 1
  const socket = service.attach({ send: raw => received.push(JSON.parse(raw)), close: status => { code = status } }, address, locality)
  socket.open()
  return {
    received, get closed() { return code },
    send: (message: SendMessage) => socket.message(JSON.stringify({ v: 1, id: String(nextId++), ...message })),
  }
}
function memory() {
  const data = new Map<string, string>()
  const store: Storage = {
    get: async key => JSON.parse(data.get(key) ?? 'null'),
    setJSON: async (key, value) => { data.set(key, JSON.stringify(value)) },
    delete: async key => { data.delete(key) },
    list: async ({ prefix }) => ({ blobs: [...data.keys()].filter(key => key.startsWith(prefix)).map(key => ({ key })) }),
  }
  return { data, store }
}
describe('workshop admission and recovery', () => {
  it('refuses new rooms at capacity while allowing entry to an existing private room', async () => {
    const service = new Workshop(undefined, 1)
    await service.start()
    try {
      const host = transport(service, 'host')
      host.send({ type: 'JOIN_ROOM', mode: 'private', name: '<Host>' })
      const seat = host.received.find(m => m.type === 'SESSION')!
      const other = transport(service, 'guest')
      other.send({ type: 'JOIN_ROOM', mode: 'quick' })
      expect(other.received.find(m => m.type === 'ERROR')?.message).toMatch(/Every table/)
      other.send({ type: 'JOIN_ROOM', mode: 'private', code: seat.code })
      await Promise.resolve()
      expect(other.received.find(m => m.type === 'SESSION')?.code).toBe(seat.code)
      expect(service.metrics().rooms).toBe(1)
    } finally { await service.shutdown() }
  })
  it('checkpoints the seat, keeps the raw token private and sends restart close code 1012', async () => {
    const { data, store } = memory()
    const old = new Workshop(new Checkpoints(store))
    await old.start()
    const player = transport(old, 'host', 'Delhi')
    player.send({ type: 'JOIN_ROOM', mode: 'private', name: 'Winter', location: true })
    const seat = player.received.find(m => m.type === 'SESSION')!
    expect(seat.destination).toBe('Delhi')
    const publicRoom = player.received.find(m => m.type === 'ROOM_STATE')!
    expect(JSON.stringify(publicRoom)).not.toContain('Delhi')
    expect(JSON.stringify(publicRoom)).not.toContain(seat.token)
    await old.shutdown()
    expect(player.closed).toBe(1012)
    expect(player.received.some(m => m.type === 'SERVER_RESTARTING')).toBe(true)
    expect(data.get('room/' + seat.code)).not.toContain(seat.token)
    const replacement = new Workshop(new Checkpoints(store))
    await replacement.start()
    try {
      const guest = transport(replacement, 'host')
      guest.send({ type: 'RECONNECT', code: seat.code, token: seat.token })
      await new Promise(resolve => setTimeout(resolve, 10))
      expect(guest.received.find(m => m.type === 'SESSION')?.player).toBe(seat.player)
      expect(guest.received.find(m => m.type === 'ROOM_STATE')?.room.players[0].connected).toBe(true)
      expect(replacement.metrics().reconnects).toBe(1)
    } finally { await replacement.shutdown() }
  })
  it('enforces request origins, bounded rate windows and plain-text nicknames', () => {
    expect(sameOrigin(new Request('https://rattle.example/api/socket', { headers: { origin: 'https://rattle.example' } }))).toBe(true)
    expect(sameOrigin(new Request('https://rattle.example/api/socket', { headers: { origin: 'https://other.example' } }))).toBe(false)
    expect(sameOrigin(new Request('http://rattle.example/api/socket', { headers: { origin: 'http://rattle.example' } }))).toBe(false)
    expect(sameOrigin(new Request('https://rattle.example/api/socket'))).toBe(false)
    expect(cleanName('  <Juniper>   12  ')).toBe('Juniper 12')
    const limit = new Limit(2, 1000)
    expect([0, 10, 20, 1001].map(now => limit.allow('host', now))).toEqual([true, true, false, true])
  })
})
