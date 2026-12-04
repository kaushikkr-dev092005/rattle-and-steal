import { WorkshopClient, base } from './client.mjs'

const health = await fetch(base + '/api/health', { signal: AbortSignal.timeout(25000) })
if (!health.ok || !(await health.json()).ready) throw new Error('Server health check failed')
const client = new WorkshopClient()
try {
  await client.wait('READY')
  const echo = Date.now()
  client.send({ type: 'PING', echo })
  await client.wait('PONG', message => message.echo === echo)
  console.log('Netlify Server health and native WebSocket round trip passed')
} finally { client.close() }
