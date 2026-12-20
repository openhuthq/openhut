import { useEditorList } from '@/lib/queries/editor-list'
import { List } from '@openhut/common/api.ts'
import * as z from 'zod/mini'
import { Webhook as BaseWebhook } from '@openhut/common/webhooks/webhook.ts'
import { Place } from '@openhut/common/channels/channel.ts'
import { request } from '@/lib/api-client'
import { webhooksKey } from '@/lib/query-keys'
import { CallCard } from '@/lib/webhook-call'

export const Webhook = z.extend(BaseWebhook, {
  channel: z.optional(z.union([z.literal('app'), Place])),
  preview: z.optional(z.nullable(CallCard)),
  filter: z.optional(z.nullable(z.string())),
  skipped: z.optional(z.number()),
})
export type Webhook = z.infer<typeof Webhook> & { rotationUncertain?: boolean }

const WEBHOOK_LIST = List(Webhook)

export function useWebhooks(botId: string, canEdit: boolean) {
  return useEditorList<Webhook>({
    botId: botId, canEdit, name: 'webhooks',
    queryKey: webhooksKey(botId),
    queryFn: () => request({ schema: WEBHOOK_LIST, of: botId, path: `/api/webhooks?${new URLSearchParams({ agentId: botId })}` }).then((page) => page.data),
  })
}
