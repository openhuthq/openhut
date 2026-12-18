import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query'
import { Deleted } from '@openhut/common/api.ts'
import type { CreateWebhook, UpdateWebhook } from '@openhut/common/webhooks/webhook.ts'
import { request } from '@/lib/api-client'
import { withBase } from '@/lib/base'
import { openhut } from '@/lib/openhut'
import { webhooksKey, webhookSetupKey } from '@/lib/query-keys'
import { Webhook } from '@/lib/queries/webhooks'

const DELETED_WEBHOOK = Deleted('webhook')

function useWebhookMutation<T>({ agentId, send }: { agentId: string; send: (input: T) => Promise<Webhook> }) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: send,
    onSuccess: (webhook) => client.setQueryData<Webhook[]>(webhooksKey(agentId), (all) => all?.some((each) => each.id === webhook.id) ? all.map((each) => each.id === webhook.id ? webhook : each) : [...all ?? [], webhook]),
  })
}

export const useCreateWebhook = (agentId: string) => useWebhookMutation({ agentId, send: (body: Omit<CreateWebhook, 'agentId'>) => request({ schema: Webhook, of: agentId, path: '/api/webhooks', method: 'POST', body: { ...body, agentId } }) })

export const useUpdateWebhook = (agentId: string) => useWebhookMutation({ agentId, send: ({ id, ...body }: { id: string } & UpdateWebhook) => request({ schema: Webhook, of: agentId, path: `/api/webhooks/${encodeURIComponent(id)}`, method: 'PATCH', body }) })

export function useRotateWebhook(agentId: string, webhookId: string) {
  const client = useQueryClient()
  const queryKey = webhooksKey(agentId)
  const mutationKey = [...queryKey, webhookId, 'rotate']
  const pending = useIsMutating({ mutationKey }) > 0
  const rotate = useMutation({
    mutationKey,
    retry: false,
    networkMode: 'always',
    mutationFn: async () => {
      // The normal request helper replays waking 503s. Rotation must be sent only once.
      const response = await openhut.cloud({
        url: withBase(`/api/webhooks/${encodeURIComponent(webhookId)}/rotations`),
        init: { method: 'POST', credentials: 'same-origin', redirect: 'error', signal: AbortSignal.timeout(30_000) },
      })
      const parsed = response.ok && Webhook.safeParse(await response.json())
      if (!parsed || !parsed.success || parsed.data.id !== webhookId || parsed.data.agentId !== agentId) throw new Error('Unconfirmed rotation')
      return parsed.data
    },
    onSettled: (saved) => {
      client.setQueryData<Webhook[]>(queryKey, (items) => items?.map((item) => item.id !== webhookId ? item : saved ?? { ...item, rotationUncertain: true }))
      void client.invalidateQueries({ queryKey: webhookSetupKey({ agentId, webhookId }) })
    },
  })
  return { pending, submit: rotate.mutate, refresh: () => client.invalidateQueries({ queryKey, exact: true }) }
}

export function useDeleteWebhook(agentId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => request({ schema: DELETED_WEBHOOK, of: agentId, path: `/api/webhooks/${encodeURIComponent(id)}`, method: 'DELETE' }),
    onSuccess: (gone) => client.setQueryData<Webhook[]>(webhooksKey(agentId), (all) => all?.filter((each) => each.id !== gone.id)),
  })
}
