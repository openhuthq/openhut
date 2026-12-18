import { createContext, useContext } from 'react'
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { List } from '@openhut/common/api.ts'
import { Ask } from '@openhut/common/asks/ask.ts'
import { request } from '@/lib/api-client'
import { agentSecretsKey, agentToolsKey, asksKey, CONNECTIONS_KEY, GRANTS_KEY, INBOX_KEY } from '@/lib/query-keys'

const ASK_LIST = List(Ask)
const REMINDER_MS = 60_000

export type Answer = { id: string; verb: 'approvals' | 'declines' | 'undos'; body: object; said?: string }

export const HoldAnswer = createContext<((answer: Answer) => void) | undefined>(undefined)

export function useAsks(agentId: string) {
  return useQuery({ queryKey: asksKey(agentId), queryFn: () => request({ schema: ASK_LIST, of: agentId, path: `/api/asks?${new URLSearchParams({ agentId })}` }).then((page) => page.data) })
}

export function useInboxAsks() {
  return useQuery({ queryKey: INBOX_KEY, queryFn: () => request({ schema: ASK_LIST, path: '/api/asks' }).then((page) => page.data), refetchInterval: REMINDER_MS })
}

export function useAnswer(agentId: string, { now = false }: { now?: boolean } = {}) {
  const client = useQueryClient()
  const hold = useContext(HoldAnswer)
  const answer = useMutation({ mutationFn: (given: Answer) => sendAnswer({ client, agentId, answer: given }) })
  const mutate: typeof answer.mutate = hold && !now ? (given) => hold(given) : answer.mutate
  return { ...answer, mutate }
}

const SETTLED = { approvals: 'done', declines: 'declined' } as const

export async function sendAnswer({ client, agentId, answer: { id, verb, body } }: { client: QueryClient; agentId: string; answer: Answer }): Promise<Ask> {
  if (verb !== 'undos') {
    await Promise.all([client.cancelQueries({ queryKey: asksKey(agentId) }), client.cancelQueries({ queryKey: INBOX_KEY })])
    client.setQueryData<Ask[]>(asksKey(agentId), (all) => all?.map((each) => each.id === id ? { ...each, status: SETTLED[verb] } : each))
    client.setQueryData<Ask[]>(INBOX_KEY, (all) => all?.filter((each) => each.id !== id))
  }
  const answered = await request({ schema: Ask, of: agentId, path: `/api/asks/${encodeURIComponent(id)}/${verb}`, method: 'POST', body, keepalive: true }).catch((err: unknown) => {
    void Promise.all([asksKey(agentId), INBOX_KEY].map((queryKey) => client.invalidateQueries({ queryKey })))
    throw err
  })
  await client.cancelQueries({ queryKey: INBOX_KEY })
  client.setQueryData<Ask[]>(asksKey(agentId), (all) => all?.map((each) => each.id === id ? answered : each))
  client.setQueryData<Ask[]>(INBOX_KEY, (all) => all?.filter((each) => each.id !== id))
  void Promise.all([INBOX_KEY, CONNECTIONS_KEY, GRANTS_KEY, agentToolsKey(agentId), agentSecretsKey(agentId)].map((queryKey) => client.invalidateQueries({ queryKey })))
  return answered
}
