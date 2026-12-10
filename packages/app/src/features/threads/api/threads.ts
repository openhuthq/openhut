import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Deleted, List } from '@openhut/common/api.ts'
import * as z from 'zod/mini'
import { ChatFile, ChatMessage, HomeFile } from '@openhut/common/threads/thread.ts'
import { request, requestBlob } from '@/lib/api-client'
import { fileSizeKey, homeFilesKey, LISTED_THREADS_KEY, listedThreadsKey, threadKey, THREADS_KEY, thumbKey, webhookSetupKey } from '@/lib/query-keys'
import { navigate } from '@/lib/router'
import { threadRoute } from '@/config/paths'
import { RASTER } from '@/features/threads/files'
import { SourcedThread } from '@/lib/places'
import { useWaking } from '@/lib/waking'

const THREAD_LIST = List(SourcedThread)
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

export function useThread({ agentId, threadId }: { agentId: string; threadId: string }) {
  const waking = useWaking()
  return useQuery({
    queryKey: threadKey(threadId),
    queryFn: () => request({ schema: THREAD_WITH_MESSAGES, of: agentId, path: threadPath(threadId) }),
    staleTime: Infinity,
    placeholderData: waking ? () => emptyThread({ agentId, threadId }) : undefined,
  })
}

export function emptyThread({ agentId, threadId }: { agentId: string; threadId: string }): ThreadWithMessages {
  const at = new Date().toISOString()
  return {
    id: threadId, object: 'thread', agentId, lead: agentId, members: [agentId], title: '', origin: { platform: 'app', label: 'App' }, place: null, readOnly: false, continueUrl: null,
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

export function useClearChat({ agentId, threadId }: { agentId: string; threadId: string }) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ uploads }: { uploads: string[] }) => request({ schema: Deleted('thread'), of: agentId, path: threadPath(threadId), method: 'DELETE', body: { uploads } }),
    onSuccess: () => client.setQueryData<ThreadWithMessages>(threadKey(threadId), (thread) => thread && { ...thread, messages: [] }),
  })
}

export function useCreateThread() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: { agentIds: string[]; text: string; people?: string[]; files?: { path: string; name?: string; mediaType: string }[] }) => request({ schema: SourcedThread, of: body.agentIds[0], path: '/api/threads', method: 'POST', body }),
    onSuccess: (thread) => {
      client.setQueryData<SourcedThread[]>(listedThreadsKey({ mine: true, archived: false }), (threads) => threads && [thread, ...threads])
      void client.invalidateQueries({ queryKey: THREADS_KEY, exact: true })
      navigate(threadRoute({ agentId: thread.agentId, threadId: thread.id }), true)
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
  return ({ agentId, threadId }: { agentId: string; threadId: string }) => request({ schema: SourcedThread, of: agentId, path: threadPath(threadId), method: 'PATCH', body: { seen: true } })
    .then(() => client.invalidateQueries({ queryKey: LISTED_THREADS_KEY }), () => undefined)
}

export function useArchiveThread(thread: SourcedThread) {
  return useSetArchived({ thread, action: 'archive' })
}

export function useUnarchiveThread(thread: SourcedThread) {
  return useSetArchived({ thread, action: 'unarchive' })
}

function useSetArchived({ thread, action }: { thread: SourcedThread; action: 'archive' | 'unarchive' }) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () => request({ schema: SourcedThread, of: thread.agentId, path: threadPath(thread.id), method: 'PATCH', body: { archived: action === 'archive' } }),
    onMutate: async () => {
      const archived = action === 'archive'
      const leaving = archived ? 'open' : 'archived'
      await client.cancelQueries({ queryKey: THREADS_KEY })
      const before = client.getQueriesData<SourcedThread[]>({ queryKey: THREADS_KEY, predicate: (query) => Array.isArray(query.state.data) })
      client.setQueryData<SourcedThread[]>(THREADS_KEY, (threads) => threads?.map((each) => each.id === thread.id ? { ...each, archived } : each))
      for (const [key] of before) if (key.at(-1) === leaving) client.setQueryData<SourcedThread[]>(key, (threads) => threads?.filter((each) => each.id !== thread.id))
      client.setQueryData<ThreadWithMessages>(threadKey(thread.id), (shown) => shown && { ...shown, archived })
      return { before }
    },
    onError: (_error, _input, saved) => { for (const [key, data] of saved?.before ?? []) client.setQueryData(key, data) },
    onSettled: () => Promise.all([client.invalidateQueries({ queryKey: THREADS_KEY, exact: true }), client.invalidateQueries({ queryKey: LISTED_THREADS_KEY }), client.invalidateQueries({ queryKey: threadKey(thread.id) })]),
  })
}

export function useRetryReply({ agentId, threadId }: { agentId: string; threadId: string }) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (messageId: string) => request({ schema: THREAD_WITH_MESSAGES, of: agentId, path: `${threadPath(threadId)}/retries`, method: 'POST', body: { messageId } }),
    onSettled: () => client.invalidateQueries({ queryKey: threadKey(threadId) }),
  })
}

export function stopThread({ agentId, threadId, only, keep }: { agentId: string; threadId: string; only?: string; keep?: boolean }) {
  const query = new URLSearchParams({ ...only && { agentId: only }, ...keep && { keep: 'true' } }).toString()
  return request({ schema: SourcedThread, of: agentId, path: `${threadPath(threadId)}/stops${query ? `?${query}` : ''}`, method: 'POST' })
}

export function unsendMessage({ agentId, threadId, messageId }: { agentId: string; threadId: string; messageId: string }) {
  return request({ schema: Deleted('message'), of: agentId, path: `${threadPath(threadId)}/messages/${encodeURIComponent(messageId)}`, method: 'DELETE' })
}

export function threadPath(threadId: string) {
  return `/api/threads/${encodeURIComponent(threadId)}`
}

export function uploadFile({ agentId, threadId, file, signal }: { agentId: string; threadId: string; file: File; signal?: AbortSignal }) {
  const query = new URLSearchParams({ name: file.name, type: file.type })
  return request({ schema: ChatFile, of: agentId, path: `${threadPath(threadId)}/files?${query}`, method: 'POST', body: file, signal })
}

export async function saveFile({ agentId, threadId, path }: { agentId: string; threadId: string; path: string }) {
  const blob = await requestBlob({ of: agentId, path: `${threadPath(threadId)}/files?${new URLSearchParams({ path })}` })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = path.slice(path.lastIndexOf('/') + 1)
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
}

export function deleteUpload({ agentId, threadId, path }: { agentId: string; threadId: string; path: string }) {
  return request({ schema: Deleted('file'), of: agentId, path: `${threadPath(threadId)}/files?${new URLSearchParams({ path })}`, method: 'DELETE' })
}

export function useHomeFiles({ agentId, threadId, paths }: { agentId: string; threadId: string; paths: string[] }) {
  return useQuery({
    queryKey: homeFilesKey({ threadId, paths }),
    queryFn: async () => new Set((await request({ schema: HOME_FILES, of: agentId, path: `${threadPath(threadId)}/files/lookups`, method: 'POST', body: { paths } })).data.map((file) => file.path)),
    enabled: paths.length > 0,
    staleTime: 60_000,
  }).data
}

export function useFileSize({ agentId, threadId, path }: { agentId: string; threadId: string; path: string }) {
  return useQuery({
    queryKey: fileSizeKey({ agentId, path }),
    queryFn: async () => (await request({ schema: HOME_FILES, of: agentId, path: `${threadPath(threadId)}/files/lookups`, method: 'POST', body: { paths: [path] } })).data[0]?.size ?? null,
    enabled: Boolean(agentId && path),
    staleTime: Infinity,
    retry: false,
  }).data ?? undefined
}

export function useThumb({ agentId, threadId, path, mediaType }: { agentId: string; threadId: string; path: string; mediaType: string }) {
  return useQuery({
    queryKey: thumbKey({ agentId, path }),
    queryFn: async () => URL.createObjectURL(new Blob([await requestBlob({ of: agentId, path: `${threadPath(threadId)}/files?${new URLSearchParams({ path })}` })], { type: mediaType })),
    enabled: RASTER.includes(mediaType),
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false,
  }).data
}

const SetupValues = z.object({ url: z.string(), secret: z.string() })

export const webhookSetupQuery = ({ agentId, webhookId }: { agentId: string; webhookId: string }) => queryOptions({
  queryKey: webhookSetupKey({ agentId, webhookId }),
  queryFn: () => request({ schema: SetupValues, of: agentId, path: `/api/webhooks/${encodeURIComponent(webhookId)}` }).then(({ url, secret }) => ({ address: url, secret })),
  staleTime: Infinity,
})
