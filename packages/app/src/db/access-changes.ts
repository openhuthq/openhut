import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { ACCESS_CHANGES_KEY } from '../lib/query-keys.ts'

type Bot = { id: string; name: string }
type Change = { agent: Bot; connectionId: string; kind: 'access' | 'permissions'; pending: boolean }
type Save = Pick<Change, 'connectionId' | 'kind'> & { agents: Bot[]; apply: (botId: string) => Promise<unknown> }

export function useAccessChanges() {
  const client = useQueryClient()
  const { data = [] } = useQuery<Change[]>({ queryKey: ACCESS_CHANGES_KEY, enabled: false })
  return {
    changes: data,
    save: (options: Save) => saveChanges({ client, ...options }),
    forget: (connectionId: string) => client.setQueryData<Change[]>(ACCESS_CHANGES_KEY, (changes = []) => changes.filter((change) => change.pending || change.connectionId !== connectionId)),
  }
}

export async function saveChanges({ client, connectionId, agents: bots, kind, apply }: Save & { client: QueryClient }) {
  const current = client.getQueryData<Change[]>(ACCESS_CHANGES_KEY) ?? []
  const busy = current.filter((change) => change.pending && change.kind === kind && change.connectionId === connectionId)
  const ready = bots.filter((bot) => !busy.some((change) => change.agent.id === bot.id))
  if (!ready.length) return
  const ids = new Set(ready.map((bot) => bot.id))
  const record = (items: Bot[], pending: boolean) => client.setQueryData<Change[]>(ACCESS_CHANGES_KEY, (changes = []) => [
    ...changes.filter((change) => change.kind !== kind || change.connectionId !== connectionId || !ids.has(change.agent.id)),
    ...items.map(({ id, name }) => ({ agent: { id, name }, connectionId, kind, pending })),
  ])
  record(ready, true)
  const results = await Promise.allSettled(ready.map(async ({ id }) => apply(id)))
  record(ready.filter((_, index) => results[index].status === 'rejected'), false)
}
