import { replyText } from '@openhut/common/threads/reply.ts'
import type { ChatMessage } from '@openhut/common/threads/thread.ts'
import { durable } from '../../core/durable.ts'
import { channelService } from '../channels/channel-service.ts'
import { gone } from '../integrations/discord/discord.ts'
import { log } from '../platform/events.ts'
import { HttpError, messageOf } from '../platform/http-error.ts'
import { threadService, type ThreadPlace } from '../threads/thread-service.ts'
import { bots } from './bots.ts'

export type Inbound = { agentId: string; place: ThreadPlace; title: string; said: { ref: string; at: Date; author: string; text: string }[] }

const turn = durable<{ threadId: string }>('chat-turn', 'latest', async ({ threadId }) => {
  const typing = await bots.typing(threadId)
  try {
    await threadService.answer({ threadId })
  } finally {
    typing()
  }
  await chat.flush(threadId)
})

const deliver = durable<{ threadId: string; messageId: string }>('chat-deliver', 'each', async ({ threadId, messageId }, { last }) => {
  const [message, where] = await Promise.all([threadService.message({ threadId, messageId }), threadService.whereOf(threadId)])
  if (!message || !where.place || metadataOf(message).delivery !== 'pending') return
  const place = where.place
  try {
    const sent = await channelService.send({ agentId: where.agentId, place, text: textOf(message), ...!place.thread_id && where.origin === 'webhook' && { startThread: where.title } })
    if (sent.threadId) await threadService.moved({ id: threadId, place: { ...place, thread_id: sent.threadId, url: sent.url } })
    await threadService.updateMetadata({ threadId, messageId, change: (metadata) => ({ ...metadata, delivery: 'sent', ref: sent.messageId }) })
  } catch (err) {
    const deleted = gone(err)
    if (last || deleted) await threadService.updateMetadata({ threadId, messageId, change: (metadata) => ({ ...metadata, delivery: 'failed', error: messageOf(err) }) })
    if (!deleted) throw err
    log.info({ event: 'chat.discord_gone', agent: where.agentId, place: place.url })
  }
})

export const chat = {
  start: (): void => bots.start(),

  async receive({ agentId, place, title, said }: Inbound): Promise<string> {
    const threadId = await threadService.placeThread({ agentId, place, title })
    const messages: ChatMessage[] = said.filter((each) => each.text.trim()).map((each) => ({ id: threadService.inboundId({ threadId, ...each }), role: 'user', parts: [{ type: 'text', text: each.text }], metadata: { author: each.author, ref: each.ref } }))
    await threadService.add({ threadId, messages })
    await turn.send(threadId, { threadId })
    return threadId
  },

  async send({ agentId, place, text }: { agentId: string; place: ThreadPlace; text: string }): Promise<{ threadId: string; messageId: string }> {
    const threadId = await threadService.placeThread({ agentId, place })
    const messageId = await threadService.post({ threadId, text })
    await chat.flush(threadId)
    return { threadId, messageId }
  },

  async refOf({ agentId, place, messageId }: { agentId: string; place: ThreadPlace; messageId: string }): Promise<string> {
    const message = await threadService.message({ threadId: await threadService.placeThread({ agentId, place }), messageId })
    if (!message) throw new HttpError(400, `There's no post ${messageId} of yours in ${place.chat_name}. Pass the id from an earlier "Posted" result in that channel.`, { param: 'reply_to' })
    const ref = metadataOf(message).ref
    if (typeof ref !== 'string') throw new HttpError(409, 'That post hasn\'t reached the channel yet. Try again in a minute.', { param: 'reply_to' })
    return ref
  },

  async flush(threadId: string): Promise<void> {
    for (const messageId of await threadService.undelivered(threadId)) await deliver.send(threadId, { threadId, messageId })
  },
}

const metadataOf = (message: ChatMessage): Record<string, unknown> => (message.metadata ?? {}) as Record<string, unknown>

const textOf = (message: ChatMessage): string => replyText(message.parts)
