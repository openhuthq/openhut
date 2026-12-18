import type { QueryClient } from '@tanstack/react-query'
import type { SourcedThread } from '../../../lib/places.ts'
import { listedThreadsKey, threadKey, THREADS_KEY } from '../../../lib/query-keys.ts'
import type { ThreadWithMessages } from './threads.ts'

export function addThread({ client, thread, text }: { client: QueryClient; thread: SourcedThread; text: string }) {
  for (const key of [THREADS_KEY, listedThreadsKey({ mine: false, archived: false })]) client.setQueryData<SourcedThread[]>(key, (threads) => threads && [thread, ...threads.filter((each) => each.id !== thread.id)])
  client.setQueryData<ThreadWithMessages>(threadKey(thread.id), { ...thread, messages: [{ id: `sent-${thread.id}`, role: 'user', parts: [{ type: 'text', text }] }] })
  void client.invalidateQueries({ queryKey: threadKey(thread.id) })
}
