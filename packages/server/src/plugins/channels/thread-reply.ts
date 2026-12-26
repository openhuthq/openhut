import * as z from 'zod/mini'
import { db } from '../../server/platform/db.ts'
import { HttpError } from '../../server/platform/http-error.ts'
import { unseal } from '../../server/platform/secrets.ts'
import { slack, SlackSecrets } from '../../server/integrations/slack/slack.ts'
import { threadService } from '../../server/threads/thread-service.ts'
import { isAdmin, type Caller } from '../../server/team/identity.ts'
import { replyText } from '@openhut/common/threads/reply.ts'

export const ApproveReply = z.object({
  draft: z.string().check(z.minLength(1), z.maxLength(100)),
  text: z.string().check(z.minLength(1), z.maxLength(3000)),
  channel: z.string(), root: z.string(),
})

const Draft = z.object({ taskId: z.string(), privateDraft: z.literal(true), personId: z.string() })

async function current(id: string, actor: Caller) {
  const { agentId, place } = await threadService.whereOf(id)
  if (place?.platform !== 'slack' || !place.thread_id) return
  const bot = await db.selectFrom('agent').select('owner_id').where('id', '=', agentId).executeTakeFirst()
  if (!bot || (!isAdmin(actor) && actor.id !== bot.owner_id)) return
  const connection = await db.selectFrom('channel').select(['allowed', 'secrets', 'status']).where('kind', '=', 'slack').where('agent_id', '=', agentId).executeTakeFirst()
  if (connection?.status !== 'connected' || !connection.allowed.split(',').includes(place.chat_id)) return
  const token = SlackSecrets.safeParse(JSON.parse(unseal(connection.secrets))).data?.botToken
  if (!token) return
  const messages = await threadService.messages(agentId)
  const last = messages.findLast(({ message }) => {
    const meta = message.metadata as Record<string, unknown> | undefined
    return meta?.taskId === id && meta.personId === actor.id
  })
  if (!last || last.message.role !== 'assistant' || !z.safeParse(Draft, last.message.metadata).success) return
  const meta = last.message.metadata as Record<string, unknown>
  if (meta.published || meta.silent || meta.failed || meta.stopped) return
  const text = replyText(last.message.parts).trim()
  if (!text || text.length > 3000) return
  return { agentId, token, message: last.message, draft: { id: last.id, text, channel: place.chat_id, root: place.thread_id, name: place.chat_name || place.chat_id } }
}

export async function draftFor(id: string, actor: Caller) {
  return (await current(id, actor))?.draft
}

export async function publishReply(id: string, actor: Caller, input: z.infer<typeof ApproveReply>) {
  const held = await current(id, actor)
  const text = input.text.trim()
  if (!text || !held || held.draft.id !== input.draft || held.draft.channel !== input.channel || held.draft.root !== input.root)
    throw new HttpError(409, 'The draft or destination changed. Review the latest reply.')
  const { message, agentId, token } = held
  await threadService.claimDraft(agentId, message)
  const sent = await slack.post({ botToken: token, channel: input.channel, threadTs: input.root, text })
  await threadService.updateMetadata({ threadId: agentId, messageId: message.id, change: meta => ({ ...meta, published: sent.messageId }) })
  await threadService.add({ threadId: id, messages: [{
    id: threadService.inboundId({ threadId: id, at: new Date(), ref: sent.messageId }),
    role: 'assistant', parts: [{ type: 'text', text }], metadata: { ref: sent.messageId, approvedBy: actor.id },
  }] })
  return { sent: true }
}
