import type { ChatMessage } from '@openhut/common/threads/thread.ts'
import { APP_PLATFORM } from '../../core/plugin.ts'
import { chat } from '../chat/flush.ts'
import { threadService, type ThreadPlace } from '../../server/threads/thread-service.ts'
import type { Origin } from './routines.ts'

export type Said = { ref: string; at: Date; author: string; text: string; parts?: ChatMessage['parts']; meta?: Record<string, unknown> }

export const inbox = {
  async receive({ botId, where, title, said }: { botId: string; where: string | ThreadPlace; title?: string; said: Said[] }): Promise<string> {
    const threadId = typeof where === 'string' ? where : await threadService.placeThread({ botId, place: where, title, text: said.at(-1)?.text, author: said.at(-1)?.author })
    const messages: ChatMessage[] = said.filter((each) => each.text.trim() || each.parts?.length).map((each) => {
      const given = Array.isArray(each.meta?.to) ? each.meta.to.filter((id): id is string => typeof id === 'string') : []
      return {
        id: threadService.inboundId({ threadId, at: each.at, ref: each.ref }),
        role: 'user',
        parts: each.parts ?? [{ type: 'text', text: each.text }],
        metadata: { ...each.meta, author: each.author, ref: each.ref, to: each.meta?.overheard ? given : [...new Set([...given, botId])] },
      }
    })
    await threadService.add({ threadId, messages })
    await chat.flush(threadId)
    return threadId
  },

  async whereOf({ botId, origin }: { botId: string; origin: Origin }): Promise<string | ThreadPlace> {
    if (origin.platform === APP_PLATFORM) return threadService.bySession({ botId, session: origin.chat_id })
    return { platform: origin.platform, chat_id: origin.chat_id, ...origin.thread_id && { thread_id: origin.thread_id }, chat_name: (origin.place as string | undefined) ?? origin.chat_name ?? '' }
  },
}
