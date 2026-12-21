import { useMemo } from 'react'
import { queryOptions, useMutation, useQuery } from '@tanstack/react-query'
import * as z from 'zod/mini'
import { Deleted, List } from '@openhut/common/api.ts'
import { Delegation } from '@openhut/common/threads/delegation.ts'
import { ChatMessage } from '@openhut/common/threads/thread.ts'
import { threadRoute } from '@/config/paths'
import { request } from '@/lib/api-client'
import { SourcedThread } from '@/lib/places'
import { delegationsKey, threadKey, WORK_KEY } from '@/lib/query-keys'
import { navigate } from '@/lib/router'
import { useWaking } from '@/lib/waking'
import { addThread } from '@/db/add-thread'
import { client } from '@/db/client'
import { PROBLEMS, commitSettlement, type Action } from '@/db/settlement-cache'
import type { Failure } from '@/db/settle'
import { defineStore } from '@/db/store'

const THREAD_LIST = List(SourcedThread)
const DELEGATIONS = List(Delegation)
const RANKS: Record<string, number> = { needs: 0, failed: 0, stopped: 0, working: 1 }

export const THREAD_WITH_MESSAGES = z.extend(SourcedThread, { messages: z.array(ChatMessage) })
export type ThreadWithMessages = z.infer<typeof THREAD_WITH_MESSAGES>

const rankOf = ({ status }: SourcedThread) => RANKS[status ?? ''] ?? 2

export const threads = defineStore<SourcedThread>({
  name: 'threads',
  part: (thread) => thread.archived ? 'archived' : 'open',
  order: (a, b) => rankOf(a) - rankOf(b) || b.updatedAt.localeCompare(a.updatedAt),
  load: async (at) => (await request({ schema: THREAD_LIST, path: at === 'archived' ? '/api/threads?archived=true' : '/api/threads' })).data,
  one: (id) => request({ schema: SourcedThread, path: `${threadPath(id)}?messages=false` }),
})

export function threadPath(threadId: string) {
  return `/api/threads/${encodeURIComponent(threadId)}`
}

export const threadQuery = ({ botId, threadId }: { botId: string; threadId: string }) => queryOptions({
  queryKey: threadKey(threadId),
  queryFn: async () => {
    const { messages, ...row } = await request({ schema: THREAD_WITH_MESSAGES, of: botId, path: threadPath(threadId) })
    void threads.seen(row)
    return { ...row, messages }
  },
  staleTime: Infinity,
})

export function useThreads() {
  return threads.use('open')
}

export function useListedThreads({ mine, archived = false }: { mine: boolean; archived?: boolean }) {
  const found = threads.use(archived ? 'archived' : 'open')
  return { ...found, data: useMemo(() => mine ? found.data?.filter((thread) => thread.mine) : found.data, [found.data, mine]) }
}

export function useThread({ botId, threadId }: { botId: string; threadId: string }) {
  const waking = useWaking()
  return useQuery({ ...threadQuery({ botId, threadId }), placeholderData: waking ? () => emptyThread({ botId, threadId }) : undefined })
}

export function emptyThread({ botId, threadId }: { botId: string; threadId: string }): ThreadWithMessages {
  const at = new Date().toISOString()
  return {
    id: threadId, object: 'thread', agentId: botId, lead: botId, members: [botId], title: '', origin: { platform: 'app', label: 'App' }, place: null, readOnly: false, continueUrl: null,
    waiting: false, activeTurn: null, turns: [], ends: [], preview: '', archivedAt: null, archived: false, startedBy: null, status: null, seenAt: null, source: 'app',
    titleBy: 'auto', progress: null, createdAt: at, updatedAt: at, messages: [],
  }
}

export function useDelegations({ parentId, enabled }: { parentId: string; enabled: boolean }) {
  return useQuery({
    queryKey: delegationsKey(parentId),
    queryFn: async () => (await request({ schema: DELEGATIONS, path: `/api/delegations?parent=${encodeURIComponent(parentId)}` })).data,
    enabled,
  })
}

export function touchThread({ messages: _, ...thread }: SourcedThread & { messages?: unknown }) {
  void threads.put({ ...thread, updatedAt: new Date().toISOString() })
  void client.invalidateQueries({ queryKey: threadKey(thread.id), refetchType: 'all' })
}

export function useCreateThread(generation?: { current: number }) {
  return useMutation({
    mutationFn: (body: { agentIds: string[]; text: string; people?: string[]; files?: { path: string; name?: string; mediaType: string }[] }) => request({ schema: SourcedThread, of: body.agentIds[0], path: '/api/threads', method: 'POST', body }),
    onMutate: () => generation?.current,
    onSuccess: (thread, { text }, started) => {
      addThread({ client, thread, text })
      void threads.put(thread)
      if (started === generation?.current) navigate(threadRoute({ botId: thread.agentId, threadId: thread.id }), true)
    },
  })
}

export function useClearChat({ botId, threadId }: { botId: string; threadId: string }) {
  return useMutation({
    mutationFn: ({ uploads }: { uploads: string[] }) => request({ schema: Deleted('thread'), of: botId, path: threadPath(threadId), method: 'DELETE', body: { uploads } }),
    onSuccess: () => {
      client.setQueryData<ThreadWithMessages>(threadKey(threadId), (thread) => thread && { ...thread, messages: [] })
      void threads.again()
    },
  })
}

export function useSnooze(thread: Pick<SourcedThread, 'id' | 'agentId'>) {
  return threads.useChange({
    to: (snoozedUntil: string | null) => ({ id: thread.id, patch: { snoozedUntil } }),
    send: (snoozedUntil) => request({ schema: SourcedThread, of: thread.agentId, path: threadPath(thread.id), method: 'PATCH', body: { snoozedUntil } }),
    after: () => {
      for (const queryKey of [threadKey(thread.id), WORK_KEY]) void client.invalidateQueries({ queryKey })
    },
  })
}

export function useRenameThread(thread: Pick<SourcedThread, 'id' | 'agentId'>) {
  return threads.useChange({
    to: (title: string) => ({ id: thread.id, patch: { title } }),
    send: (title) => request({ schema: SourcedThread, of: thread.agentId, path: threadPath(thread.id), method: 'PATCH', body: { title } }),
    after: ({ title }) => client.setQueryData<ThreadWithMessages>(threadKey(thread.id), (shown) => shown && { ...shown, title }),
  })
}

export function seeThread({ botId, threadId }: { botId: string; threadId: string }) {
  return request({ schema: SourcedThread, of: botId, path: threadPath(threadId), method: 'PATCH', body: { seen: true } }).then(threads.seen, () => undefined)
}

export function useSettlementProblems() {
  return useQuery<Failure[]>({ queryKey: PROBLEMS, initialData: [], enabled: false, gcTime: Infinity }).data
}

export function useSettle(scope: string) {
  return (action: Action) => commitSettlement(client, scope, action, {
    write: (thread) => request({ schema: SourcedThread, of: thread.agentId, path: threadPath(thread.id), method: 'PATCH', body: { archived: action.settled !== false }, signal: AbortSignal.timeout(30_000) }),
    read: (thread) => request({ schema: SourcedThread, of: thread.agentId, path: threadPath(thread.id), signal: AbortSignal.timeout(15_000) }),
  })
}
