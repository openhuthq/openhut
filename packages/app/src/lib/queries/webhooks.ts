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

export function useWebhooks(agentId: string, canEdit: boolean) {
  return useEditorList<Webhook>({
    agentId, canEdit, name: 'webhooks',
    queryKey: webhooksKey(agentId),
    queryFn: () => request({ schema: WEBHOOK_LIST, of: agentId, path: `/api/webhooks?${new URLSearchParams({ agentId })}` }).then((page) => page.data),
  })
}
