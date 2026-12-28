import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query'
import * as z from 'zod/mini'
import { Deleted, List } from '@openhut/common/api.ts'
import { Place } from '@openhut/common/channels/channel.ts'
import { Webhook as BaseWebhook, type CreateWebhook, type UpdateWebhook } from '@openhut/common/webhooks/webhook.ts'
import { useEditorList } from '@/db/editor-list'
import { defineStore } from '@/db/store'
import { request } from '@/lib/api-client'
import { withBase } from '@/lib/base'
import { openhut } from '@/lib/openhut'
import { webhookSetupKey } from '@/lib/query-keys'
import { notice } from '@/lib/toast'
import { CallCard } from '@/lib/webhook-call'

export const Webhook = z.extend(BaseWebhook, {
  channel: z.optional(z.union([z.literal('app'), Place])),
  preview: z.optional(z.nullable(CallCard)),
  filter: z.optional(z.nullable(z.string())),
  skipped: z.optional(z.number()),
})
export type Webhook = z.infer<typeof Webhook> & { rotationUncertain?: boolean }

const WEBHOOK_LIST = List(Webhook)
const DELETED_WEBHOOK = Deleted('webhook')

const pathOf = (id: string) => `/api/webhooks/${encodeURIComponent(id)}`

export const webhooks = defineStore<Webhook>({
  name: 'webhooks',
  part: (webhook) => webhook.agentId,
  load: async (botId) => (await request({ schema: WEBHOOK_LIST, of: botId, path: `/api/webhooks?${new URLSearchParams({ agentId: botId })}` })).data,
})

export function useWebhooks(botId: string, canEdit: boolean) {
  return useEditorList({ store: webhooks, botId, canEdit, name: 'webhooks' })
}

export const useCreateWebhook = (botId: string) => webhooks.useChange({ send: (body: Omit<CreateWebhook, 'agentId'>) => request({ schema: Webhook, of: botId, path: '/api/webhooks', method: 'POST', body: { ...body, agentId: botId } }) })

export const useUpdateWebhook = (botId: string) => webhooks.useChange({ to: ({ id, ...patch }: { id: string } & UpdateWebhook) => ({ id, patch }), send: ({ id, ...body }) => request({ schema: Webhook, of: botId, path: pathOf(id), method: 'PATCH', body }) })

export function useDeleteWebhook(botId: string) {
  return webhooks.useChange({
    to: (id: string) => ({ id, patch: null }),
    send: (id) => request({ schema: DELETED_WEBHOOK, of: botId, path: pathOf(id), method: 'DELETE' }).then(() => null),
    onError: () => notice({ title: 'Couldn’t delete the webhook', note: 'It may still get calls. Check it, then try again.', failure: true }),
  })
}

export function useRotateWebhook(botId: string, webhookId: string) {
  const client = useQueryClient()
  const mutationKey = ['webhook-rotation', webhookId]
  const pending = useIsMutating({ mutationKey }) > 0
  const rotate = useMutation({
    mutationKey,
    retry: false,
    networkMode: 'always',
    mutationFn: async () => {
      const response = await openhut.cloud({
        url: withBase(`${pathOf(webhookId)}/rotations`),
        init: { method: 'POST', credentials: 'same-origin', redirect: 'error', signal: AbortSignal.timeout(30_000) },
      })
      const parsed = response.ok && Webhook.safeParse(await response.json())
      if (!parsed || !parsed.success || parsed.data.id !== webhookId || parsed.data.agentId !== botId) throw new Error('Unconfirmed rotation')
      return parsed.data
    },
    onSettled: async (saved) => {
      const before = webhooks.read(botId)?.find((each) => each.id === webhookId)
      const after = saved ?? (before && { ...before, rotationUncertain: true })
      if (after) await webhooks.put(after)
      void client.invalidateQueries({ queryKey: webhookSetupKey({ botId, webhookId }) })
    },
  })
  return { pending, submit: rotate.mutate, refresh: () => webhooks.again() }
}
