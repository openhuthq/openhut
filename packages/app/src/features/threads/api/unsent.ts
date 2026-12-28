import { useSyncExternalStore } from 'react'
import * as z from 'zod/mini'
import { client } from '@/db/client'
import { threadPath } from '@/db/threads'
import type { BotMessage } from '@/features/threads/components/messages'
import { outbox } from '@/features/threads/outbox'
import { request } from '@/lib/api-client'
import { BASE } from '@/lib/base'
import { threadKey } from '@/lib/query-keys'

const refresh = (thread: string) => client.invalidateQueries({ queryKey: threadKey(thread) })

export const unsent = outbox<BotMessage>({
  storage: globalThis.localStorage,
  prefix: `openhut.unsent${BASE}.`,
  online: () => navigator.onLine,
  post: ({ thread, message, people, replyTo, typedAfter }) =>
    request({ schema: z.unknown(), path: `${threadPath(thread)}/messages`, method: 'POST', body: { trigger: 'submit-message', message, people, replyTo, typedAfter } })
      .then(() => refresh(thread), (error: unknown) => { void refresh(thread); throw error }),
})

export const useUnsent = () => useSyncExternalStore(unsent.watch, unsent.read)

if (typeof window !== 'undefined') {
  addEventListener('online', () => unsent.again())
  unsent.again()
}
