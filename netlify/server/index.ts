import { getWebSockets, upgradeWebSocket, onHealthCheck, onShutdown, onStart } from '@netlify/server'
import type { Context } from '@netlify/server'
import { SOCKET_PATH } from '../../shared/protocol.ts'
import { GLOBE_PATH } from '../../shared/globe.ts'
import { Workshop } from '../../server/rooms/workshop.ts'
import { cleanName, demoAuthorized, sameOrigin } from '../../server/security/admission.ts'

const workshop = new Workshop()
const noStore = { 'cache-control': 'no-store' }
onStart(async () => {
  workshop.enableBlobs()
  await workshop.start()
})
onHealthCheck(() => workshop.health())
onShutdown(async ({ drained }) => {
  await workshop.shutdown()
  for (const socket of getWebSockets()) socket.close(1012, 'Workshop restarting')
  await drained
})
export default async function handler(request: Request, context: Context) {
  const url = new URL(request.url)
  if (request.method === 'GET' && url.pathname === '/api/health') {
    return Response.json({ ready: workshop.ready, ...workshop.metrics(), ai: workshop.ai.status(), globe: { viewers: workshop.globe.viewerCount, events: workshop.globe.ring.length, dropped: workshop.globe.dropped } }, { headers: noStore, status: workshop.ready ? 200 : 503 })
  }
  // Demo only. The Server receives /api/* only, so the route lives under /api. It answers 404 unless DEMO_MODE=1 and the secret matches.
  if (url.pathname === '/api/__demo/graceful-restart') {
    if (request.method !== 'POST' || !demoAuthorized(process.env, request.headers.get('x-demo-secret'))) return new Response('Not found', { status: 404 })
    const hold = Math.min(15_000, Math.max(0, Number(url.searchParams.get('hold')) || 0))
    return Response.json({ restarted: true, ...await workshop.gracefulRestart(hold) }, { headers: noStore })
  }
  if (request.method === 'GET' && url.pathname === '/api/tables') return Response.json({ tables: workshop.publicTables(context.ip) }, { headers: noStore })
  const replay = /^\/api\/replay\/([A-Za-z0-9_-]{1,64})$/.exec(url.pathname)
  if (replay && request.method === 'GET') {
    const record = await workshop.replay(replay[1], context.ip)
    return record
      ? Response.json(record, { headers: { 'cache-control': 'public, max-age=60' } })
      : new Response('Not found', { status: 404, headers: noStore })
  }
  if (url.pathname === GLOBE_PATH && request.headers.get('upgrade')?.toLowerCase() === 'websocket') {
    if (!sameOrigin(request, context.site?.url)) return new Response('Origin denied', { status: 403 })
    if (!workshop.canWatchGlobe(context.ip)) return new Response('The wall is closed or busy', { status: 503, headers: noStore })
    const { socket, response } = upgradeWebSocket(request, { idleTimeout: 40 })
    const wall = workshop.attachGlobe(socket)
    socket.onopen = wall.open
    socket.onclose = wall.close
    socket.onerror = wall.close
    socket.onmessage = ({ data }) => wall.message(data)
    return response
  }
  if (url.pathname === SOCKET_PATH && request.headers.get('upgrade')?.toLowerCase() === 'websocket') {
    if (!sameOrigin(request, context.site?.url)) return new Response('Origin denied', { status: 403 })
    if (!workshop.canUpgrade(context.ip)) return new Response('Workshop busy', { status: 503, headers: noStore })
    const { socket, response } = upgradeWebSocket(request, { idleTimeout: 20 })
    const link = workshop.attach(socket, context.ip, cleanName(context.geo?.city || context.geo?.country?.name), { country: context.geo?.country?.code, countryName: cleanName(context.geo?.country?.name) })
    socket.onopen = link.open
    socket.onclose = link.close
    socket.onerror = link.close
    socket.onmessage = ({ data }) => link.message(data)
    return response
  }
  // Production serves /globe and /replay/* from the redirects in netlify.toml. Netlify Dev sends unknown paths here instead, so answer with the app shell.
  if (request.method === 'GET' && (url.pathname === '/globe' || /^\/replay\/[A-Za-z0-9_-]{1,64}$/.test(url.pathname))) {
    const shell = await fetch(new URL('/index.html', url.origin))
    if (shell.ok) return new Response(shell.body, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } })
  }
  return new Response('Not found', { status: 404 })
}
