import type { QueryClient } from '@tanstack/react-query'
import type { SourcedThread } from '../lib/places.ts'
import { threadKey } from '../lib/query-keys.ts'
import type { ThreadWithMessages } from './threads.ts'

export function addThread({ client, thread, text }: { client: QueryClient; thread: SourcedThread; text: string }) {
  client.setQueryData<ThreadWithMessages>(threadKey(thread.id), { ...thread, messages: [{ id: `sent-${thread.id}`, role: 'user', parts: [{ type: 'text', text }] }] })
  void client.invalidateQueries({ queryKey: threadKey(thread.id) })
}
