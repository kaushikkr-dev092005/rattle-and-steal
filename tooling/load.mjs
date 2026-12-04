import { performance } from 'node:perf_hooks'
import { base, WorkshopClient, pause } from './client.mjs'

if (!['localhost', '127.0.0.1'].includes(new URL(base).hostname) && process.env.ALLOW_REMOTE_LOAD !== '1') {
  throw new Error('Remote load requires an authorized target and ALLOW_REMOTE_LOAD=1.')
}
const target = Math.max(1, Math.min(24, Number(process.argv[2]) || 24))
const clients = []
try {
  const starts = await Promise.all(Array.from({ length: target }, async () => {
    const start = performance.now()
    const client = new WorkshopClient()
    clients.push(client)
    await client.wait('READY')
    client.send({ type: 'JOIN_ROOM', mode: 'quick' })
    await client.wait('SESSION')
    const { room } = await client.wait('ROOM_STATE')
    if (room.players.length !== 4 || room.players.filter(p => p.bot).length !== 3) throw new Error('Invalid roster')
    return performance.now() - start
  }))
  for (let i = 0; i < 4; i++) {
    await Promise.all(clients.map(async client => {
      const echo = Date.now()
      client.send({ type: 'PING', echo })
      await client.wait('PONG', message => message.echo === echo)
    }))
    await pause(380)
  }
  starts.sort((a, b) => a - b)
  const health = await (await fetch(base + '/api/health')).json()
  console.log(JSON.stringify({
    clients: clients.length, p50JoinMs: Math.round(starts[Math.floor(starts.length * .5)]),
    p95JoinMs: Math.round(starts[Math.min(starts.length - 1, Math.ceil(starts.length * .95) - 1)]),
    server: health, pings: 4 * clients.length, failures: 0,
  }))
} finally { clients.forEach(client => client.close()) }
