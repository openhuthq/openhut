import type { Thread } from '@openhut/common/threads/thread.ts'
import { cardPreview } from '@openhut/common/threads/reply.ts'
import { continuesReply } from './rows.ts'

type Preview = Pick<Thread, 'firstReply' | 'replies' | 'preview' | 'previewBy' | 'lead' | 'replyCoders' | 'members'>

// A coding task often starts with only “Codex is on it.” Prefer the bot's result.
export function threadPreview(thread: Preview) {
  const result = thread.replyCoders?.length && thread.preview && thread.previewBy && thread.members.includes(thread.previewBy)
  return cardPreview(result ? { ...thread, firstReply: undefined } : thread)
}

type Reply = { id: string; role: string; metadata?: unknown; parts: { type: string }[] }

// Keep the activity under the result when a bot continues its reply. Only project
// the displayed messages. Retries, copies and persisted messages keep their IDs.
export function withRunResults<T extends Reply>(messages: T[], lead: string) {
  const display = new Map<T, T>()
  for (const [i, start] of messages.entries()) {
    const result = messages[i + 1]
    if (!result || !start.parts.some(part => part.type === 'data-runs') || !start.parts.some(part => part.type === 'text')) continue
    if (!continuesReply({ kind: 'message', message: start, live: false }, result, lead)) continue
    if (!result.parts.some(part => part.type === 'text') || result.parts.some(part => part.type === 'data-runs') || (result.metadata as { failed?: boolean } | undefined)?.failed) continue
    display.set(start, { ...start, parts: start.parts.filter(part => part.type !== 'data-runs') })
    display.set(result, { ...result, parts: [...result.parts, ...start.parts.filter(part => part.type === 'data-runs')] })
  }
  return display
}
