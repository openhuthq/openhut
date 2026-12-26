import type { AssistantMessageEvent, Model, ProviderStreams } from '@earendil-works/pi-ai'
import { lazyStream } from '@earendil-works/pi-ai/api/lazy'
import * as z from 'zod'

const failure = z.object({ error: z.object({ code: z.string().nullish(), type: z.string().nullish() }) })

async function limitMessage(response: Response) {
  const body = await response.json().catch(() => null)
  const error = failure.safeParse(body).data?.error
  switch ((error?.code || error?.type)?.toLowerCase()) {
    case 'usage_limit_reached': return undefined // Keep pi-ai's plan and reset time.
    case 'usage_not_included': return 'This request is not included in your ChatGPT plan.'
    case 'rate_limit_exceeded': return 'ChatGPT rate limit reached. Try again later.'
    default: return response.status === 429 ? 'ChatGPT rejected the request (HTTP 429). Try again later.' : undefined
  }
}

export function codexStreams(token: string): ProviderStreams {
  const wrap = (method: 'stream' | 'streamSimple'): ProviderStreams['stream'] => (model, context, options) => {
    // pi-ai needs the original status, headers and body to decide when to retry.
    // Only inspect the last failed attempt, scoped to this stream.
    let failureResponse: Response | undefined
    const fetchAs: typeof fetch = async (url, init) => {
      await failureResponse?.body?.cancel().catch(() => {})
      failureResponse = undefined
      const headers = new Headers(init?.headers)
      headers.set('authorization', `Agent ${token}`)
      headers.delete('chatgpt-account-id')
      const response = await fetch(url, { ...init, headers })
      if (!response.ok) failureResponse = response.clone()
      return response
    }

    async function* events(): AsyncGenerator<AssistantMessageEvent> {
      const codex: ProviderStreams = await import('@earendil-works/pi-ai/api/openai-codex-responses')
      const source = codex[method](model, context, { ...options, transport: 'sse', fetch: fetchAs, onPayload: verbose(options?.onPayload) })
      for await (const event of source) {
        if (event.type === 'error' && event.reason === 'error' && failureResponse) {
          const errorMessage = await limitMessage(failureResponse)
          if (errorMessage) {
            yield { ...event, error: { ...event.error, errorMessage } }
            continue
          }
        }
        yield event
      }
    }
    return lazyStream(model, async () => events(), undefined, options?.signal)
  }
  return { stream: wrap('stream'), streamSimple: wrap('streamSimple') }
}

type OnPayload = (payload: unknown, model: Model<string>) => unknown
const verbose = (inner: OnPayload | undefined): OnPayload => async (payload, model) => {
  const body = (await inner?.(payload, model)) ?? payload
  return body && typeof body === 'object' ? { ...body, text: { ...(body as { text?: object }).text, verbosity: 'medium' } } : body
}
