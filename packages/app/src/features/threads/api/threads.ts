import { keepPreviousData, queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as z from 'zod/mini'
import { Deleted, List } from '@openhut/common/api.ts'
import { ChatFile, HomeFile } from '@openhut/common/threads/thread.ts'
import { THREAD_WITH_MESSAGES, threadPath } from '@/db/threads'
import { RASTER } from '@/features/threads/files'
import { request, requestBlob } from '@/lib/api-client'
import { SourcedThread } from '@/lib/places'
import { fileSizeKey, homeFilesKey, threadKey, thumbKey, webhookSetupKey } from '@/lib/query-keys'

const HOME_FILES = List(HomeFile)
const THREADS = List(SourcedThread)

export function useRetryReply({ botId, threadId }: { botId: string; threadId: string }) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (messageId: string) => request({ schema: THREAD_WITH_MESSAGES, of: botId, path: `${threadPath(threadId)}/retries`, method: 'POST', body: { messageId } }),
    onSettled: () => client.invalidateQueries({ queryKey: threadKey(threadId) }),
  })
}

export function useLastChat(botId: string) {
  return useQuery({
    queryKey: [...threadKey(botId), 'archived'],
    queryFn: async () => (await request({ schema: THREADS, of: botId, path: `/api/threads?${new URLSearchParams({ agentId: botId, archived: 'true' })}` })).data
      .filter((each) => each.savedChat).sort((a, b) => (b.archivedAt ?? '').localeCompare(a.archivedAt ?? ''))[0] ?? null,
  }).data
}

export function stopThread({ botId, threadId, only, commands, background }: { botId: string; threadId: string; only?: string; commands?: boolean; background?: boolean }) {
  const query = new URLSearchParams({ ...only && { agentId: only }, ...commands && { commands: 'true' }, ...background && { background: 'true' } }).toString()
  return request({ schema: SourcedThread, of: botId, path: `${threadPath(threadId)}/stops${query ? `?${query}` : ''}`, method: 'POST' })
}

export function uploadFile({ botId, threadId, file, signal }: { botId: string; threadId: string; file: File; signal?: AbortSignal }) {
  const query = new URLSearchParams({ name: file.name, type: file.type })
  return request({ schema: ChatFile, of: botId, path: `${threadPath(threadId)}/files?${query}`, method: 'POST', body: file, signal })
}

// The message a file was sent in picks the right copy: a bot often writes the same path again.
export type FileRef = { botId: string; threadId: string; path: string; messageId?: string }

export const fileUrl = ({ threadId, path, messageId }: Omit<FileRef, 'botId'>) => `${threadPath(threadId)}/files?${new URLSearchParams({ path, ...messageId && { message: messageId } })}`

export async function saveFile({ botId, ...file }: FileRef) {
  const { path } = file
  const blob = await requestBlob({ of: botId, path: fileUrl(file) })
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
    placeholderData: keepPreviousData,
  }).data
}

export function useFileSize({ botId, threadId, path, messageId }: FileRef) {
  return useQuery({
    queryKey: fileSizeKey({ botId, path, messageId }),
    queryFn: async () => (await request({ schema: HOME_FILES, of: botId, path: `${threadPath(threadId)}/files/lookups`, method: 'POST', body: { paths: [path] } })).data[0]?.size ?? null,
    enabled: Boolean(botId && path),
    staleTime: Infinity,
    retry: false,
  }).data ?? undefined
}

export function useThumb({ botId, mediaType, ...file }: FileRef & { mediaType: string }) {
  return useQuery({
    queryKey: thumbKey({ botId, ...file }),
    queryFn: async () => URL.createObjectURL(new Blob([await requestBlob({ of: botId, path: fileUrl(file) })], { type: mediaType })),
    enabled: RASTER.includes(mediaType),
    staleTime: Infinity,
    retry: false,
  })
}

const SetupValues = z.object({ url: z.string(), secret: z.string() })

export const webhookSetupQuery = ({ botId, webhookId }: { botId: string; webhookId: string }) => queryOptions({
  queryKey: webhookSetupKey({ botId, webhookId }),
  queryFn: () => request({ schema: SetupValues, of: botId, path: `/api/webhooks/${encodeURIComponent(webhookId)}` }).then(({ url, secret }) => ({ address: url, secret })),
  staleTime: Infinity,
})
