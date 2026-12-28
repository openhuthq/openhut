import { tasksByRoot } from '@openhut/common/threads/activity.ts'
import { queryOptions, useMutation, useQuery } from '@tanstack/react-query'
import * as z from 'zod/mini'
import { List } from '@openhut/common/api.ts'
import { ChatMessage } from '@openhut/common/threads/thread.ts'
import { request } from '@/lib/api-client'
import { SourcedThread } from '@/lib/places'
import { threadKey } from '@/lib/query-keys'
import { useWaking } from '@/lib/waking'
import { client } from '@/db/client'
import { defineStore } from '@/db/store'

const THREAD_LIST = List(SourcedThread)
const RANKS: Record<string, number> = { needs: 0, failed: 0, stopped: 0, working: 1 }

export const THREAD_WITH_MESSAGES = z.extend(SourcedThread, { messages: z.array(ChatMessage), tasks: z.optional(z.array(SourcedThread)) })
export type ThreadWithMessages = z.infer<typeof THREAD_WITH_MESSAGES>

const rankOf = ({ status }: SourcedThread) => RANKS[status ?? ''] ?? 2

export const threads = defineStore<SourcedThread>({
  name: 'threads',
  part: (thread) => thread.archived ? [] : 'open',
  order: (a, b) => rankOf(a) - rankOf(b) || b.updatedAt.localeCompare(a.updatedAt),
  load: async () => (await request({ schema: THREAD_LIST, path: '/api/threads' })).data,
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
  gcTime: 6 * 3_600_000,
})

export function useThreads() {
  return threads.use('open')
}

export function useChatTasks(main: boolean, snapshot?: SourcedThread[]) {
  const open = useThreads()
  return { loading: main && !snapshot && open.isLoading, byRoot: tasksByRoot(snapshot, open.data) }
}

export function useThread({ botId, threadId }: { botId: string; threadId: string }) {
  const waking = useWaking()
  return useQuery({ ...threadQuery({ botId, threadId }), placeholderData: waking ? () => emptyThread({ botId, threadId }) : undefined })
}

function emptyThread({ botId, threadId }: { botId: string; threadId: string }): ThreadWithMessages {
  const at = new Date().toISOString()
  return {
    id: threadId, object: 'thread', agentId: botId, lead: botId, members: [botId], title: '', origin: { platform: 'app', label: 'App' }, place: null, readOnly: false, continueUrl: null,
    waiting: false, activeTurn: null, turns: [], ends: [], preview: '', archivedAt: null, archived: false, startedBy: null, status: null, seenAt: null, source: 'app',
    progress: null, createdAt: at, updatedAt: at, messages: [],
  }
}

export function touchThread({ messages: _, ...thread }: SourcedThread & { messages?: unknown }) {
  void threads.put({ ...thread, updatedAt: new Date().toISOString() })
  void client.invalidateQueries({ queryKey: threadKey(thread.id), refetchType: 'all' })
}

export function useArchiveChat(botId: string) {
  return useMutation({
    mutationFn: (lastMessageId: string) => request({ schema: SourcedThread, of: botId, path: threadPath(botId) + '/settle', method: 'POST', body: { lastMessageId } }),
    onSuccess: () => threads.drop(botId),
    onSettled: () => client.invalidateQueries({ queryKey: threadKey(botId) }),
  })
}

export function seeThread({ botId, threadId }: { botId: string; threadId: string }) {
  return request({ schema: SourcedThread, of: botId, path: threadPath(threadId), method: 'PATCH', body: { seen: true } }).then(threads.seen, () => undefined)
}
