// Model access. The server never decides anything from a model reply: replies are parsed, validated and clamped by the callers.
export type AiRequest = { system: string; user: string; maxTokens: number; timeoutMs: number }
export type AiReply = { text: string; inputTokens: number; outputTokens: number; stop?: string }
export interface AiClient { complete(request: AiRequest): Promise<AiReply> }
export type Env = Record<string, string | undefined>

export const DEFAULT_MODEL = 'claude-haiku-5-5'
// Presence only. Values are never logged, returned or stored.
export function gatewayPresence(env: Env) {
  return {
    anthropicKey: !!env.ANTHROPIC_API_KEY, anthropicBase: !!env.ANTHROPIC_BASE_URL,
    gatewayKey: !!env.NETLIFY_AI_GATEWAY_KEY, gatewayUrl: !!env.NETLIFY_AI_GATEWAY_URL,
  }
}
export type Presence = ReturnType<typeof gatewayPresence>
export const hasGateway = (presence: Presence) => presence.anthropicKey || presence.gatewayKey

// Official SDK with no explicit key or base URL: the Netlify AI Gateway injects ANTHROPIC_API_KEY and ANTHROPIC_BASE_URL.
export function sdkClient(model: string): AiClient {
  let client: Promise<{ messages: { create(body: unknown, options?: unknown): Promise<unknown> } }> | undefined
  return {
    async complete({ system, user, maxTokens, timeoutMs }) {
      client ??= import('@anthropic-ai/sdk').then(({ default: Anthropic }) => new Anthropic({ maxRetries: 0 }) as never)
      const reply = await (await client).messages.create(
        { model, max_tokens: maxTokens, system, messages: [{ role: 'user', content: user }], thinking: { type: 'disabled' } }, // plain structured output: reasoning would only spend the token budget
        { timeout: timeoutMs, signal: AbortSignal.timeout(timeoutMs) },
      ) as { content?: Array<{ type: string; text?: string }>; stop_reason?: string; usage?: { input_tokens?: number; output_tokens?: number } }
      return {
        text: (reply.content ?? []).filter(part => part.type === 'text').map(part => part.text ?? '').join(''),
        inputTokens: reply.usage?.input_tokens ?? 0, outputTokens: reply.usage?.output_tokens ?? 0, stop: reply.stop_reason,
      }
    },
  }
}
// Fallback when the Netlify Server process does not receive the gateway variables: call a small Netlify Function that does.
export function functionClient(url: string, secret: string, fetcher: typeof fetch = fetch): AiClient {
  return {
    async complete(request) {
      const response = await fetcher(url, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-ai-proxy-secret': secret },
        body: JSON.stringify({ system: request.system, user: request.user, maxTokens: request.maxTokens, timeoutMs: request.timeoutMs }),
        signal: AbortSignal.timeout(request.timeoutMs),
      })
      if (!response.ok) throw new Error('AI function returned ' + response.status)
      const body = await response.json() as Partial<AiReply>
      return { text: String(body.text ?? ''), inputTokens: Number(body.inputTokens) || 0, outputTokens: Number(body.outputTokens) || 0 }
    },
  }
}
export function extractJson(text: string): unknown {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return
  try { return JSON.parse(text.slice(start, end + 1)) } catch { return }
}
