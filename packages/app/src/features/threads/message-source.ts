import * as z from 'zod/mini'
import type { ThreadOrigin } from '@openhut/common/threads/thread.ts'

const Sent = z.object({ via: z.optional(z.string()), client: z.optional(z.string()) })
const kinds = { routine: 'Routine', webhook: 'Webhook', slack: 'Slack', telegram: 'Telegram', discord: 'Discord' }

export function messageSource(metadata: unknown, origin?: ThreadOrigin) {
  const { via, client } = z.safeParse(Sent, metadata).data ?? {}
  // An MCP client's display name can be anything, including "Routine".
  if (client) return { kind: 'MCP', name: via || 'MCP' }
  if (origin && origin.platform !== 'app') {
    const kind = kinds[origin.platform]
    return { kind, name: origin.label || kind, url: origin.url }
  }
  if (!via) return
  const [kind, ...parts] = via.split(' · ')
  if (Object.values(kinds).includes(kind)) return { kind, name: parts.join(' · ') || kind }
  return { kind: 'App', name: via }
}
