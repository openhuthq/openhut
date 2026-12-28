import { tasksByRoot } from '@openhut/common/threads/activity.ts'
import { queryOptions, useMutation, useQuery } from '@tanstack/react-query'
import * as z from 'zod/mini'
import { List } from '@openhut/common/api.ts'
import { Delegation } from '@openhut/common/threads/delegation.ts'
import { ChatMessage } from '@openhut/common/threads/thread.ts'
import { threadRoute } from '@/config/paths'
import { request } from '@/lib/api-client'
import { SourcedThread } from '@/lib/places'
import { delegationsKey, threadKey } from '@/lib/query-keys'
import { navigate } from '@/lib/router'
import { useWaking } from '@/lib/waking'
import { client } from '@/db/client'
import { PROBLEMS, commitSettlement, type Action } from '@/db/settlement-cache'
import type { Failure } from '@/db/settle'
import { defineStore } from '@/db/store'

const THREAD_LIST = List(SourcedThread)
const DELEGATIONS = List(Delegation)
const RANKS: Record<string, number> = { needs: 0, failed: 0, stopped: 0, working: 1 }

export const THREAD_WITH_MESSAGES = z.extend(SourcedThread, { messages: z.array(ChatMessage), tasks: z.optional(z.array(SourcedThread)) })
export type ThreadWithMessages = z.infer<typeof THREAD_WITH_MESSAGES>

const rankOf = ({ status }: SourcedThread) => RANKS[status ?? ''] ?? 2

const SETTLED = 'archived:'
const settledIn = (botId: string) => `${SETTLED}${botId}`

export const threads = defineStore<SourcedThread>({
  name: 'threads',
  part: (thread) => thread.archived ? settledIn(thread.agentId) : 'open',
  order: (a, b) => rankOf(a) - rankOf(b) || b.updatedAt.localeCompare(a.updatedAt),
  load: async (at) => (await request({ schema: THREAD_LIST, path: at === 'open' ? '/api/threads' : `/api/threads?archived=true&agentId=${encodeURIComponent(at.slice(SETTLED.length))}` })).data,
  one: (id) => request({ schema: SourcedThread, path: `${threadPath(id)}?messages=false` }),
})

export function threadPath(threadId: string) {
  return `/api/threads/${encodeURIComponent(threadId)}`
}

export const threadQuery = ({ botId, threadId }: { botId: string; threadId: string }) => queryOptions({
  queryKey: threadKey(threadId),
  queryFn: async (): Promise<ThreadWithMessages> => {
    const { messages, tasks, ...row } = await request({ schema: THREAD_WITH_MESSAGES, of: botId, path: threadPath(threadId) })
    void threads.seen(row)
    return { ...row, messages, tasks }
  },
  staleTime: Infinity,
})

export function useThreads() {
  return threads.use('open')
}

export function useChatTasks(botId: string, main: boolean, snapshot?: SourcedThread[]) {
  const open = useThreads()
  const archived = threads.use(settledIn(botId), { enabled: main })
  return {
    loading: main && !snapshot && (open.isLoading || archived.isLoading),
    byRoot: tasksByRoot(snapshot, open.data, archived.data),
  }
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

export function useStartThread() {
  return useMutation({
    mutationFn: ({ botId, messageId }: { botId: string; messageId: string }) => request({ schema: SourcedThread, of: botId, path: '/api/threads', method: 'POST', body: { root: messageId } }),
    onMutate: () => location.pathname,
    onSuccess: (thread, _, started) => {
      void threads.put(thread)
      if (started === location.pathname) navigate(threadRoute({ botId: thread.agentId, threadId: thread.id }))
    },
  })
}

export function useSavedChats(botId: string) {
  const open = useThreads().data ?? []
  const archived = threads.use(settledIn(botId)).data ?? []
  return [...open, ...archived].filter(thread => thread.agentId === botId && thread.savedChat)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

export function useArchiveChat(botId: string) {
  return useMutation({
    mutationFn: (lastMessageId: string) => request({ schema: SourcedThread, of: botId, path: threadPath(botId) + '/settle', method: 'POST', body: { lastMessageId } }),
    onSuccess: async (saved) => {
      await threads.put(saved)
      await threads.drop(botId)
    },
    onSettled: () => client.invalidateQueries({ queryKey: threadKey(botId) }),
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
    write: (thread) => request({ schema: SourcedThread, of: thread.agentId, path: threadPath(thread.id), method: 'PATCH', body: { archived: action.settled !== false, ...action.stop && { stop: true } }, signal: AbortSignal.timeout(action.stop ? 60_000 : 30_000) }),
    read: (thread) => request({ schema: SourcedThread, of: thread.agentId, path: threadPath(thread.id), signal: AbortSignal.timeout(15_000) }),
  })
}
