import type { ReplyTo } from '@openhut/common/threads/thread.ts'
import { isStop, isYes } from '@openhut/common/threads/typed.ts'

export type From = 'typed' | 'dictated' | 'card'

export function outgoing({ text, from, busy, helped = false, files, picked, app, last }: { text: string; from: From; busy: boolean; helped?: boolean; files: boolean; picked?: ReplyTo; app?: ReplyTo; last?: string }): 'stop' | { replyTo?: ReplyTo; typedAfter?: string } {
  if (from === 'card') return {}
  if ((busy || helped) && !files && isStop(text)) return 'stop'
  const typed = from === 'typed'
  const replyTo = picked ?? (typed && isYes(text) ? undefined : app)
  return { replyTo, typedAfter: typed && !busy && !replyTo ? last : undefined }
}
