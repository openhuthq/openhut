import { createContext, useContext } from 'react'
import { useMutation } from '@tanstack/react-query'
import { List } from '@openhut/common/api.ts'
import { Ask, Finding } from '@openhut/common/asks/ask.ts'
import { client } from '@/db/client'
import { connections, grants } from '@/db/connections'
import { defineStore } from '@/db/store'
import { request } from '@/lib/api-client'
import { botSecretsKey, botToolsKey } from '@/lib/query-keys'

const ASK_LIST = List(Ask)
const INBOX = 'inbox'
const REMINDER_MS = 60_000
const SETTLED = { approvals: 'done', declines: 'declined' } as const

export type Answer = { id: string; verb: 'approvals' | 'declines' | 'undos'; body: object; said?: string }

export const HoldAnswer = createContext<((answer: Answer) => void) | undefined>(undefined)

export const asks = defineStore<Ask>({
  name: 'asks',
  part: (ask) => [ask.agentId, ...ask.yours ? [INBOX] : []],
  order: (a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id),
  load: async (at) => (await request({ schema: ASK_LIST, path: at === INBOX ? '/api/asks?includeSnoozed=true' : `/api/asks?${new URLSearchParams({ agentId: at })}` })).data,
  one: (id) => request({ schema: Ask, path: `/api/asks/${encodeURIComponent(id)}` }),
})

export const inboxAsks = () => asks.read(INBOX)

export function useAsks(botId: string) {
  return asks.use(botId)
}

export const briefings = defineStore<Finding>({
  name: 'briefings',
  load: async () => (await request({ schema: List(Finding), path: '/api/briefings' })).data,
})

export function useInboxAsks() {
  const inbox = asks.use(INBOX, { refetchInterval: REMINDER_MS })
  const now = Date.now()
  const later: (Ask & { snoozedUntil: string })[] = []
  const data = inbox.data?.filter(ask => {
    if (!ask.snoozedUntil || Date.parse(ask.snoozedUntil) <= now) return true
    later.push({ ...ask, snoozedUntil: ask.snoozedUntil })
    return false
  })
  return { ...inbox, data, later }
}

export function snooze(id: string, snoozedUntil: string | null) {
  return asks.change({
    input: { id, snoozedUntil },
    to: ({ id, snoozedUntil }) => ({ id, patch: { snoozedUntil } }),
    send: ({ id, snoozedUntil }) => request({ schema: Ask, path: `/api/asks/${encodeURIComponent(id)}`, method: 'PATCH', body: { snoozedUntil } }),
  })
}

export function useAnswer(botId: string, { now = false }: { now?: boolean } = {}) {
  const hold = useContext(HoldAnswer)
  const answer = useMutation({ mutationKey: ['answer', botId], mutationFn: (given: Answer) => sendAnswer({ botId, answer: given }) })
  const mutate: typeof answer.mutate = hold && !now ? (given) => hold(given) : answer.mutate
  return { ...answer, mutate }
}

export function sendAnswer({ botId, answer }: { botId: string; answer: Answer }): Promise<Ask> {
  return asks.change({
    input: answer,
    to: ({ id, verb }) => ({ id, patch: verb === 'undos' ? {} : { status: SETTLED[verb], yours: false } }),
    send: ({ id, verb, body }) => request({ schema: Ask, of: botId, path: `/api/asks/${encodeURIComponent(id)}/${verb}`, method: 'POST', body, keepalive: true }),
    after: () => {
      for (const store of [asks, connections, grants]) void store.again()
      for (const queryKey of [botToolsKey(botId), botSecretsKey(botId)]) void client.invalidateQueries({ queryKey })
    },
  }).catch((error: unknown) => {
    void asks.again()
    throw error
  })
}
