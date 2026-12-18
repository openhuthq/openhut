import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { ACCESS_CHANGES_KEY } from '../query-keys.ts'

type Agent = { id: string; name: string }
type Change = { agent: Agent; connectionId: string; kind: 'access' | 'permissions'; pending: boolean }
type Save = Pick<Change, 'connectionId' | 'kind'> & { agents: Agent[]; apply: (agentId: string) => Promise<unknown> }

export function useAccessChanges() {
  const client = useQueryClient()
  const { data = [] } = useQuery<Change[]>({ queryKey: ACCESS_CHANGES_KEY, enabled: false })
  return { changes: data, save: (options: Save) => saveChanges({ client, ...options }) }
}

export async function saveChanges({ client, connectionId, agents, kind, apply }: Save & { client: QueryClient }) {
  const current = client.getQueryData<Change[]>(ACCESS_CHANGES_KEY) ?? []
  const busy = current.filter((change) => change.pending && change.kind === kind && change.connectionId === connectionId)
  const ready = agents.filter((agent) => !busy.some((change) => change.agent.id === agent.id))
  if (!ready.length) return
  const ids = new Set(ready.map((agent) => agent.id))
  const record = (items: Agent[], pending: boolean) => client.setQueryData<Change[]>(ACCESS_CHANGES_KEY, (changes = []) => [
    ...changes.filter((change) => change.kind !== kind || change.connectionId !== connectionId || !ids.has(change.agent.id)),
    ...items.map(({ id, name }) => ({ agent: { id, name }, connectionId, kind, pending })),
  ])
  record(ready, true)
  const results = await Promise.allSettled(ready.map(async ({ id }) => apply(id)))
  record(ready.filter((_, index) => results[index].status === 'rejected'), false)
}
