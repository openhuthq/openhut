import type { AssistantMessageEvent, ProviderStreams } from '@earendil-works/pi-ai'
import { lazyStream } from '@earendil-works/pi-ai/api/lazy'
import { getCurrentTools } from '@earendil-works/pi-ai/utils/transcript'
import * as z from 'zod/mini'
import type { Slot } from '../plugins/models/model-slots.ts'

// Only the dedicated OpenAI connection can switch to Responses. A compatible
// endpoint can use the same model names without implementing hosted tools.
const RESPONSES = /^(?:gpt-4\.1(?:-mini)?|gpt-5(?:\.\d+)?(?:-mini|-nano)?|gpt-6(?:\.\d+)?-(?:astra|luna|sol|terra)|o3|o4-mini)(?:-\d{4}-\d{2}-\d{2})?$/

export function searchTool({ provider, model }: Slot) {
  switch (provider) {
    case 'openrouter': return { type: 'openrouter:web_search' }
    case 'claude': return { type: 'web_search_20250305', name: 'web_search', max_uses: 5 }
    case 'codex': return { type: 'web_search', external_web_access: true }
    case 'openai': return RESPONSES.test(model) ? { type: 'web_search' } : undefined
  }
}

export type SearchTool = NonNullable<ReturnType<typeof searchTool>>

const payloadWithTools = z.looseObject({ tools: z.array(z.unknown()) })
function isSearch(tool: unknown) {
  return !!tool && typeof tool === 'object' && 'type' in tool && typeof tool.type === 'string' && /^(?:openrouter:)?web_search(?:_|$)/.test(tool.type)
}

// Pi normalizes the answer text but drops the provider's citation metadata.
// Only inspect citation events, never parse or retain the full token stream.
function collect(links: Set<string>, data: unknown) {
  function add(citation: unknown) {
    if (!citation || typeof citation !== 'object' || !('url' in citation) || typeof citation.url !== 'string') return
    const link = URL.parse(citation.url)
    if (link && ['https:', 'http:'].includes(link.protocol)) links.add(link.href)
  }
  if (!data || typeof data !== 'object') return
  if ('annotation' in data) add(data.annotation)
  if ('delta' in data && data.delta && typeof data.delta === 'object' && 'citation' in data.delta) add(data.delta.citation)
  if ('choices' in data && Array.isArray(data.choices)) {
    const annotations = data.choices[0]?.delta?.annotations
    if (Array.isArray(annotations)) for (const item of annotations) add(item?.url_citation)
  }
}

export function withWebSearch(streams: ProviderStreams, tool?: SearchTool): ProviderStreams {
  if (!tool) return streams
  const wrap = (method: 'stream' | 'streamSimple'): ProviderStreams['stream'] => (model, context, options) => {
    const run = streams[method]
    if (!getCurrentTools(context.messages).length) return run(model, context, options)

    async function* events(): AsyncGenerator<AssistantMessageEvent> {
      const links = new Set<string>()
      let added = false
      let started = false
      let status = 0
      const source = run(model, context, {
        ...options,
        async onPayload(payload, model) {
          const body = await options?.onPayload?.(payload, model) ?? payload
          const parsed = payloadWithTools.safeParse(body)
          if (!parsed.success || !parsed.data.tools.length || parsed.data.tools.some(isSearch)) return body
          added = true
          return { ...parsed.data, tools: [...parsed.data.tools, tool] }
        },
        onResponse(response, model) {
          status = response.status
          return options?.onResponse?.(response, model)
        },
        onProviderStreamEvent(data, model) {
          collect(links, data)
          return options?.onProviderStreamEvent?.(data, model)
        },
      })
      for await (const event of source) {
        // A plan or workspace can disable search for an otherwise supported model.
        // Never replay a started stream, unrelated error, or cancelled request.
        if (!started && added && event.type === 'error' && event.reason === 'error' && !options?.signal?.aborted
          && [400, 403, 422].includes(status) && /web[ _-]?search/i.test(event.error.errorMessage ?? '')) {
          yield* run(model, context, options)
          return
        }
        started = true
        if (event.type === 'done' && event.reason === 'stop' && links.size) {
          const text = event.message.content.filter(part => part.type === 'text').map(part => part.text).join('')
          const missing = [...links].filter(url => !text.includes(url))
          if (text && text.trim() !== '[SILENT]' && missing.length) {
            const footer = '\n\n' + missing.map((url, i) => `[Source ${i + 1}](<${url}>)`).join(' · ')
            event.message.content.push({ type: 'text', text: footer })
          }
        }
        yield event
      }
    }
    return lazyStream(model, async () => events(), undefined, options?.signal)
  }
  return { ...streams, stream: wrap('stream'), streamSimple: wrap('streamSimple') }
}
