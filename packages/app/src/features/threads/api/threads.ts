import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Deleted, List } from '@openhut/common/api.ts'
import * as z from 'zod/mini'
import { ChatFile, ChatMessage, HomeFile } from '@openhut/common/threads/thread.ts'
import { Delegation } from '@openhut/common/threads/delegation.ts'
import { request, requestBlob } from '@/lib/api-client'
import { WORK_KEY, fileSizeKey, homeFilesKey, LISTED_THREADS_KEY, listedThreadsKey, delegationsKey, threadKey, THREADS_KEY, thumbKey, webhookSetupKey } from '@/lib/query-keys'
import { navigate } from '@/lib/router'
import { threadRoute } from '@/config/paths'
import { RASTER } from '@/features/threads/files'
import { SourcedThread } from '@/lib/places'
import { commitSettlement, PROBLEMS, type Action } from '../settlement-cache'
import type { Failure } from '../settle'
import { useWaking } from '@/lib/waking'
import { addThread } from '@/features/threads/api/add-thread'

const THREAD_LIST = List(SourcedThread)
const DELEGATIONS = List(Delegation)
const THREAD_WITH_MESSAGES = z.extend(SourcedThread, { messages: z.array(ChatMessage) })
export type ThreadWithMessages = z.infer<typeof THREAD_WITH_MESSAGES>
const HOME_FILES = List(HomeFile)

export function useThreads() {
  return useQuery({
    queryKey: THREADS_KEY,
    queryFn: async () => (await request({ schema: THREAD_LIST, path: '/api/threads' })).data,
  })
}

export function useListedThreads({ mine, archived = false }: { mine: boolean; archived?: boolean }) {
  const query = new URLSearchParams({ ...(mine ? { mine: '1' } : {}), ...(archived ? { archived: 'true' } : {}) })
  return useQuery({
    queryKey: listedThreadsKey({ mine, archived }),
    queryFn: async () => (await request({ schema: THREAD_LIST, path: `/api/threads${query.size ? `?${query}` : ''}` })).data,
  })
}

export function useDelegations({ parentId, enabled }: { parentId: string; enabled: boolean }) {
  return useQuery({
    queryKey: delegationsKey(parentId),
    queryFn: async () => (await request({ schema: DELEGATIONS, path: `/api/delegations?parent=${encodeURIComponent(parentId)}` })).data,
    enabled,
  })
}

export function useThread({ botId, threadId }: { botId: string; threadId: string }) {
  const waking = useWaking()
  return useQuery({ ...threadQuery({ botId, threadId }), placeholderData: waking ? () => emptyThread({ botId, threadId }) : undefined })
}

export const threadQuery = ({ botId, threadId }: { botId: string; threadId: string }) => queryOptions({
  queryKey: threadKey(threadId),
  queryFn: () => request({ schema: THREAD_WITH_MESSAGES, of: botId, path: threadPath(threadId) }),
  staleTime: Infinity,
})

export function emptyThread({ botId, threadId }: { botId: string; threadId: string }): ThreadWithMessages {
  const at = new Date().toISOString()
  return {
    id: threadId, object: 'thread', agentId: botId, lead: botId, members: [botId], title: '', origin: { platform: 'app', label: 'App' }, place: null, readOnly: false, continueUrl: null,
    waiting: false, activeTurn: null, turns: [], ends: [], preview: '', archivedAt: null, archived: false, startedBy: null, status: null, seenAt: null, source: 'app',
    titleBy: 'auto', progress: null, createdAt: at, updatedAt: at, messages: [],
  }
}

export function useTouchThread() {
  const client = useQueryClient()
  return (thread: SourcedThread) => {
    client.setQueryData<SourcedThread[]>(THREADS_KEY, (threads) => threads && [{ ...thread, updatedAt: new Date().toISOString() }, ...threads.filter((each) => each.id !== thread.id)])
    void client.invalidateQueries({ queryKey: threadKey(thread.id), refetchType: 'all' })
  }
}

export function useClearChat({ botId, threadId }: { botId: string; threadId: string }) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ uploads }: { uploads: string[] }) => request({ schema: Deleted('thread'), of: botId, path: threadPath(threadId), method: 'DELETE', body: { uploads } }),
    onSuccess: () => client.setQueryData<ThreadWithMessages>(threadKey(threadId), (thread) => thread && { ...thread, messages: [] }),
  })
}

export function useCreateThread(generation?: { current: number }) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: { agentIds: string[]; text: string; people?: string[]; files?: { path: string; name?: string; mediaType: string }[] }) => request({ schema: SourcedThread, of: body.agentIds[0], path: '/api/threads', method: 'POST', body }),
    onMutate: () => generation?.current,
    onSuccess: (thread, { text }, started) => {
      addThread({ client, thread, text })
      void client.invalidateQueries({ queryKey: THREADS_KEY, exact: true })
      if (started === generation?.current) navigate(threadRoute({ botId: thread.agentId, threadId: thread.id }), true)
    },
  })
}

export function useSnooze(thread: Pick<SourcedThread, 'id' | 'agentId'>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (snoozedUntil: string | null) => request({ schema: SourcedThread, of: thread.agentId, path: threadPath(thread.id), method: 'PATCH', body: { snoozedUntil } }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: THREADS_KEY, exact: true })
      void client.invalidateQueries({ queryKey: threadKey(thread.id) })
      void client.invalidateQueries({ queryKey: LISTED_THREADS_KEY })
      void client.invalidateQueries({ queryKey: WORK_KEY })
    },
  })
}

export function useRenameThread(thread: Pick<SourcedThread, 'id' | 'agentId'>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (title: string) => request({ schema: SourcedThread, of: thread.agentId, path: threadPath(thread.id), method: 'PATCH', body: { title } }),
    onSuccess: (renamed) => {
      client.setQueryData<ThreadWithMessages>(threadKey(thread.id), (shown) => shown && { ...shown, title: renamed.title })
      void client.invalidateQueries({ queryKey: LISTED_THREADS_KEY })
      void client.invalidateQueries({ queryKey: THREADS_KEY, exact: true })
    },
  })
}

export function useSeeThread() {
  const client = useQueryClient()
  return ({ botId, threadId }: { botId: string; threadId: string }) => request({ schema: SourcedThread, of: botId, path: threadPath(threadId), method: 'PATCH', body: { seen: true } })
    .then(() => client.invalidateQueries({ queryKey: LISTED_THREADS_KEY }), () => undefined)
}

export function useSettlementProblems() {
  return useQuery<Failure[]>({ queryKey: PROBLEMS, initialData: [], enabled: false, gcTime: Infinity }).data
}

export function useSettle(scope: string) {
  const client = useQueryClient()
  return (action: Action) => commitSettlement(client, scope, action, {
    write: thread => request({ schema: SourcedThread, of: thread.agentId, path: threadPath(thread.id), method: 'PATCH', body: { archived: action.settled !== false }, signal: AbortSignal.timeout(30_000) }),
    read: thread => request({ schema: SourcedThread, of: thread.agentId, path: threadPath(thread.id), signal: AbortSignal.timeout(15_000) }),
  })
}

export function useRetryReply({ botId, threadId }: { botId: string; threadId: string }) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (messageId: string) => request({ schema: THREAD_WITH_MESSAGES, of: botId, path: `${threadPath(threadId)}/retries`, method: 'POST', body: { messageId } }),
    onSettled: () => client.invalidateQueries({ queryKey: threadKey(threadId) }),
  })
}

export function stopThread({ botId, threadId, only, keep }: { botId: string; threadId: string; only?: string; keep?: boolean }) {
  const query = new URLSearchParams({ ...only && { agentId: only }, ...keep && { keep: 'true' } }).toString()
  return request({ schema: SourcedThread, of: botId, path: `${threadPath(threadId)}/stops${query ? `?${query}` : ''}`, method: 'POST' })
}

export function threadPath(threadId: string) {
  return `/api/threads/${encodeURIComponent(threadId)}`
}

export function uploadFile({ botId, threadId, file, signal }: { botId: string; threadId: string; file: File; signal?: AbortSignal }) {
  const query = new URLSearchParams({ name: file.name, type: file.type })
  return request({ schema: ChatFile, of: botId, path: `${threadPath(threadId)}/files?${query}`, method: 'POST', body: file, signal })
}

export async function saveFile({ botId, threadId, path }: { botId: string; threadId: string; path: string }) {
  const blob = await requestBlob({ of: botId, path: `${threadPath(threadId)}/files?${new URLSearchParams({ path })}` })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = path.slice(path.lastIndexOf('/') + 1)
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
}

export function deleteUpload({ botId, threadId, path }: { botId: string; threadId: string; path: string }) {
  return request({ schema: Deleted('file'), of: botId, path: `${threadPath(threadId)}/files?${new URLSearchParams({ path })}`, method: 'DELETE' })
}

export function useHomeFiles({ botId, threadId, paths }: { botId: string; threadId: string; paths: string[] }) {
  return useQuery({
    queryKey: homeFilesKey({ threadId, paths }),
    queryFn: async () => new Set((await request({ schema: HOME_FILES, of: botId, path: `${threadPath(threadId)}/files/lookups`, method: 'POST', body: { paths } })).data.map((file) => file.path)),
    enabled: paths.length > 0,
    staleTime: 60_000,
  }).data
}

export function useFileSize({ botId, threadId, path }: { botId: string; threadId: string; path: string }) {
  return useQuery({
    queryKey: fileSizeKey({ botId, path }),
    queryFn: async () => (await request({ schema: HOME_FILES, of: botId, path: `${threadPath(threadId)}/files/lookups`, method: 'POST', body: { paths: [path] } })).data[0]?.size ?? null,
    enabled: Boolean(botId && path),
    staleTime: Infinity,
    retry: false,
  }).data ?? undefined
}

export function useThumb({ botId, threadId, path, mediaType }: { botId: string; threadId: string; path: string; mediaType: string }) {
  return useQuery({
    queryKey: thumbKey({ botId, path }),
    queryFn: async () => URL.createObjectURL(new Blob([await requestBlob({ of: botId, path: `${threadPath(threadId)}/files?${new URLSearchParams({ path })}` })], { type: mediaType })),
    enabled: RASTER.includes(mediaType),
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false,
  })
}

const SetupValues = z.object({ url: z.string(), secret: z.string() })

export const webhookSetupQuery = ({ botId, webhookId }: { botId: string; webhookId: string }) => queryOptions({
  queryKey: webhookSetupKey({ botId, webhookId }),
  queryFn: () => request({ schema: SetupValues, of: botId, path: `/api/webhooks/${encodeURIComponent(webhookId)}` }).then(({ url, secret }) => ({ address: url, secret })),
  staleTime: Infinity,
})
