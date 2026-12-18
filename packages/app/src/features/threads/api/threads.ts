import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Deleted, List } from '@openhut/common/api.ts'
import * as z from 'zod/mini'
import { ChatFile, ChatMessage, HomeFile } from '@openhut/common/threads/thread.ts'
import { Delegation } from '@openhut/common/threads/delegation.ts'
import { request, requestBlob } from '@/lib/api-client'
import { WORK_KEY, THREAD_RECOVERY_KEY, fileSizeKey, homeFilesKey, LISTED_THREADS_KEY, listedThreadsKey, delegationsKey, threadKey, THREADS_KEY, thumbKey, webhookSetupKey } from '@/lib/query-keys'
import { navigate } from '@/lib/router'
import { threadRoute } from '@/config/paths'
import { RASTER } from '@/features/threads/files'
import { SourcedThread } from '@/lib/places'
import { changeThreads, type Change, type Target, type Recovery } from '@/features/threads/settle'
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

export function useThread({ agentId, threadId }: { agentId: string; threadId: string }) {
  const waking = useWaking()
  return useQuery({ ...threadQuery({ agentId, threadId }), placeholderData: waking ? () => emptyThread({ agentId, threadId }) : undefined })
}

export const threadQuery = ({ agentId, threadId }: { agentId: string; threadId: string }) => queryOptions({
  queryKey: threadKey(threadId),
  queryFn: () => request({ schema: THREAD_WITH_MESSAGES, of: agentId, path: threadPath(threadId) }),
  staleTime: Infinity,
})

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
    onSuccess: (thread, { text }) => {
      addThread({ client, thread, text })
      void client.invalidateQueries({ queryKey: THREADS_KEY, exact: true })
      navigate(threadRoute({ agentId: thread.agentId, threadId: thread.id }), true)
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
  return ({ agentId, threadId }: { agentId: string; threadId: string }) => request({ schema: SourcedThread, of: agentId, path: threadPath(threadId), method: 'PATCH', body: { seen: true } })
    .then(() => client.invalidateQueries({ queryKey: LISTED_THREADS_KEY }), () => undefined)
}

export function useSettle() {
  const client = useQueryClient()
  return async ({ threads, settled = true, checkOnly }: Change) => {
    const result = await changeThreads({
      threads, settled, checkOnly,
      write: (thread) => request({ schema: SourcedThread, of: thread.agentId, path: threadPath(thread.id), method: 'PATCH', body: { archived: settled }, signal: AbortSignal.timeout(30_000) }),
      read: (thread) => request({ schema: SourcedThread, of: thread.agentId, path: threadPath(thread.id), signal: AbortSignal.timeout(15_000) }),
    })
    const known = [...result.confirmed, ...result.failed]
    const byId = new Map(known.map((thread) => [thread.id, thread]))
    for (const thread of known) {
      client.setQueryData<ThreadWithMessages>(threadKey(thread.id), (shown) => shown && { ...shown, ...thread })
    }
    const current = (thread: SourcedThread) => byId.get(thread.id) ?? thread
    client.setQueryData<SourcedThread[]>(THREADS_KEY, (list) => list?.map(current).filter((thread) => !thread.archived))
    for (const mine of [false, true]) for (const archived of [false, true]) {
      client.setQueryData<SourcedThread[]>(listedThreadsKey({ mine, archived }), (list) => {
        if (!list) return
        const rows = list.map(current).filter((thread) => thread.archived === archived)
        if (mine) return rows
        const present = new Set(rows.map((thread) => thread.id))
        return [...known.filter((thread) => thread.archived === archived && !present.has(thread.id)), ...rows]
      })
    }
    client.setQueriesData<Delegation[]>({ queryKey: [...LISTED_THREADS_KEY, 'delegations'] }, (list) => list?.filter((row) => !byId.get(row.id)?.archived))
    client.setQueriesData<Recovery>({ queryKey: THREAD_RECOVERY_KEY }, (state) => {
      if (!state) return
      const keep = (thread: Target) => byId.get(thread.id)?.archived !== false
      return { ...state, recent: state.recent.filter(keep), batch: state.batch.filter(keep), failures: state.failures.filter(({ thread, settled }) => byId.get(thread.id)?.archived !== settled) }
    })
    void client.invalidateQueries({ queryKey: THREADS_KEY, exact: true })
    const refreshed = client.invalidateQueries({ queryKey: LISTED_THREADS_KEY })
    if (!settled) await refreshed
    for (const { id } of threads) void client.invalidateQueries({ queryKey: threadKey(id) })
    return result
  }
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
  })
}

const SetupValues = z.object({ url: z.string(), secret: z.string() })

export const webhookSetupQuery = ({ agentId, webhookId }: { agentId: string; webhookId: string }) => queryOptions({
  queryKey: webhookSetupKey({ agentId, webhookId }),
  queryFn: () => request({ schema: SetupValues, of: agentId, path: `/api/webhooks/${encodeURIComponent(webhookId)}` }).then(({ url, secret }) => ({ address: url, secret })),
  staleTime: Infinity,
})
