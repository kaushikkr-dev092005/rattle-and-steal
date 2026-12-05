// OPTIONAL fallback. Not deployed by default: it lives outside Netlify's default functions directory.
// Use it only if /api/health reports ai.mode "off" with ai.gateway all false inside the Server process, because the
// AI Gateway documents injection for Functions and does not name Netlify Server. To enable:
//   1. In netlify.toml add:  [functions]  directory = "netlify/ai-function"
//   2. Set env vars AI_MODE=function, AI_PROXY_SECRET=<random 32+ chars>, AI_FUNCTION_URL=https://<site>/.netlify/functions/ai-complete
// The function receives the gateway variables from the platform and the SDK needs no key or base URL.
import { timingSafeEqual } from 'node:crypto'
import Anthropic from '@anthropic-ai/sdk'

const MAX_BODY = 8_000
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))

export default async function handler(request: Request) {
  const secret = process.env.AI_PROXY_SECRET
  if (request.method !== 'POST' || !secret || secret.length < 32) return new Response('Not found', { status: 404 })
  if (!same(request.headers.get('x-ai-proxy-secret') ?? '', secret)) return new Response('Forbidden', { status: 403 })
  const raw = await request.text()
  if (raw.length > MAX_BODY) return new Response('Too large', { status: 413 })
  let body: { system?: unknown; user?: unknown; maxTokens?: unknown; timeoutMs?: unknown }
  try { body = JSON.parse(raw) } catch { return new Response('Bad request', { status: 400 }) }
  if (typeof body.system !== 'string' || typeof body.user !== 'string') return new Response('Bad request', { status: 400 })
  const maxTokens = Math.min(2000, Math.max(16, Number(body.maxTokens) || 700))
  const timeout = Math.min(8000, Math.max(500, Number(body.timeoutMs) || 4000))
  try {
    const reply = await new Anthropic({ maxRetries: 0 }).messages.create(
      { model: process.env.AI_MODEL || 'claude-haiku-5-5', max_tokens: maxTokens, system: body.system, messages: [{ role: 'user', content: body.user }], thinking: { type: 'disabled' } },
      { timeout, signal: AbortSignal.timeout(timeout) },
    )
    return Response.json({
      text: reply.content.filter(part => part.type === 'text').map(part => part.text).join(''),
      inputTokens: reply.usage.input_tokens, outputTokens: reply.usage.output_tokens,
    })
  } catch { return new Response('Upstream failure', { status: 502 }) }
}
