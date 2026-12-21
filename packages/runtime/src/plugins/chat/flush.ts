import { setImmediate as nextTick } from 'node:timers/promises'
import { SPEC_DATA_PART_TYPE } from '@json-render/core'
import { parseCard, type CardSpec } from '@openhut/common/cards/card.ts'
import { replyOf, replyText } from '@openhut/common/threads/reply.ts'
import type { ChatMessage } from '@openhut/common/threads/thread.ts'
import { durable } from '../../core/durable.ts'
import { botService } from '../../server/bots/bot-service.ts'
import { channelService } from '../channels/channel-service.ts'
import { gone } from '../../server/integrations/discord/discord.ts'
import { db } from '../../server/platform/db.ts'
import { listen, log } from '../../server/platform/events.ts'
import { HttpError, messageOf } from '../../server/platform/http-error.ts'
import type { Caller } from '../../server/team/identity.ts'
import { taggedIn, threadService, type ThreadPlace } from '../../server/threads/thread-service.ts'
import { discordBots } from './discord-bots.ts'
import { orgScope } from '../../server/platform/org-scope.ts'
import { roster } from '../../server/team/people.ts'
import { inbox } from '../inbox/inbox.ts'
import { DELEGATED } from '../delegations/service.ts'
import { runs } from '../coders/run.ts'
import { asks } from '../../core/asks.ts'
import { notesOf, replyCards } from '../../server/reply/cards.ts'
import { pushService } from '../push/push-service.ts'
import { repost } from '../../server/reply/actions.ts'

const MAX_HOPS = 3
const MAX_TRIES = 3
const SWEEP_MS = 5 * 60_000
const LEARN_AFTER_MS = 5_000
export const STOPPED_HOPS = 'Stopped after 3 hand-offs between bots. Tag a bot to keep going.'

export const unreachedNote = (names: string[]): string => `Couldn't pass this to ${names.join(' and ')}. ${names.length > 1 ? 'They aren\'t' : 'It isn\'t'} shared with the team, so ${names.length > 1 ? 'they' : 'it'} can't be reached from here.`

export const retryable = (err: unknown): boolean => !(err instanceof HttpError && err.status === 502)

const turn = durable<{ threadId: string; agentId?: string }>('chat-turn', 'latest', async ({ threadId, agentId: botId }, { last, attempt }) => {
  const early = await threadService.replies({ threadId }) === 0
  if (early) await naming.send(threadId, { threadId })
  const typing = await discordBots.typing({ threadId, botId })
  const { saved, retryIn } = await threadService.answer({ threadId, botId, final: last || attempt >= MAX_TRIES - 1 }).catch((err: unknown) => {
    if (retryable(err)) throw err
    log.warn({ event: 'chat.not_answering', thread: threadId, agent: botId, error: messageOf(err) })
    return { saved: true, retryIn: undefined }
  }).finally(typing)
  if (retryIn) setTimeout(() => void chat.flush(threadId).catch((err: unknown) => log.warn({ event: 'chat.retry_failed', thread: threadId, error: messageOf(err) })), retryIn).unref()
  if (saved && !early && await threadService.replies({ threadId }) === 1) await naming.send(threadId, { threadId })
  if (saved) await learning.send(threadId, { threadId }, { afterMs: LEARN_AFTER_MS })
  if (saved) await pushService.replied(threadId)
  if (saved) await chat.flush(threadId)
})

const learning = durable<{ threadId: string }>('agent-learn', 'latest', async ({ threadId }) => {
  try {
    log.info({ event: 'agent.reviewed', thread: threadId, reviewed: await threadService.review({ threadId }) })
  } catch (err) {
    log.warn({ event: 'agent.review_failed', thread: threadId, error: messageOf(err) })
  }
})

const naming = durable<{ threadId: string }>('thread-name', 'latest', async ({ threadId }, { last }) => {
  try {
    const title = await threadService.autoName({ threadId })
    log.info({ event: 'thread.named', thread: threadId, named: !!title })
  } catch (err) {
    log.warn({ event: 'thread.name_failed', thread: threadId, error: messageOf(err), last })
    if (!last) throw err
  }
}, { backoff: true })

const deliver = durable<{ threadId: string; messageId: string }>('chat-deliver', 'each', async ({ threadId, messageId }, { last }) => {
  const [message, where] = await Promise.all([threadService.message({ threadId, messageId }), threadService.whereOf(threadId)])
  if (!message || !where.place || metadataOf(message).delivery !== 'pending') return
  const place = where.place
  const author = typeof metadataOf(message).agentId === 'string' ? String(metadataOf(message).agentId) : where.agentId
  try {
    const via = author !== where.agentId ? { via: where.agentId } : {}
    const text = [textOf(message), ...notesOf(message.parts)].filter(Boolean).join('\n\n')
    const sent = text.trim() || cardIn(message) ? await channelService.send({ botId: author, place, text, ...via, ...cardSpread(message) }) : { messageId: '' }
    await threadService.updateMetadata({ threadId, messageId, change: (metadata) => ({ ...metadata, delivery: 'sent', ref: sent.messageId }) })
    for (const each of await replyCards({ parts: message.parts, botId: author, threadId })) {
      const posted = await channelService.postCard({ botId: author, place, card: each.card, ...via }).catch((err: unknown) => log.warn({ event: 'chat.card_failed', thread: threadId, error: messageOf(err) }))
      if (posted && each.askId) await asks.keepPost({ id: each.askId, post: { agentId: author, place, ref: posted.messageId } })
    }
  } catch (err) {
    const deleted = gone(err)
    if (last || deleted) await threadService.updateMetadata({ threadId, messageId, change: (metadata) => ({ ...metadata, delivery: 'failed', error: messageOf(err) }) })
    if (!deleted) throw err
    log.info({ event: 'chat.discord_gone', agent: author, place: place.url })
  }
  if (metadataOf(message).handoff === 'pending') await chat.flush(threadId)
}, { backoff: true })

const handoff = durable<{ threadId: string; messageId: string }>('chat-handoff', 'each', async ({ threadId, messageId }) => {
  const message = await threadService.message({ threadId, messageId })
  const metadata = message ? metadataOf(message) : {}
  if (!message || metadata.handoff !== 'pending') return
  const where = await threadService.whereOf(threadId)
  const from = typeof metadata.agentId === 'string' ? metadata.agentId : where.agentId
  const team = await teamOf(from)
  const tagged = taggedIn({ text: textOf(message), names: team }).filter((id) => id !== from)
  const hops = typeof metadata.hops === 'number' ? metadata.hops : 0
  const halted = await threadService.halted(threadId)
  const stopped = !halted && hops >= MAX_HOPS && tagged.length > 0
  if (stopped) await threadService.stopChain({ threadId, id: `${messageId}-stop`, text: STOPPED_HOPS })
  const to = stopped || halted ? [] : (await Promise.all(tagged.map(async (botId) => await mayReach({ by: metadata.by, from, place: where.place, botId }) ? [botId] : []))).flat()
  const unreached = stopped || halted ? [] : tagged.filter((id) => !to.includes(id))
  if (unreached.length) await threadService.note({ threadId, id: `${messageId}-unreached`, text: unreachedNote(unreached.map((id) => team.get(id) ?? id)) })
  const movedTo = to.length && threadId === where.agentId ? await threadService.moveReply({ threadId, messageId }) : undefined
  await threadService.updateMetadata({ threadId, messageId, change: (each) => ({ ...each, handoff: 'done', ...movedTo ? { moved: movedTo } : to.length && { to } }) })
  log.info({ event: 'chat.handoff', thread: threadId, from, to, unreached, stopped, halted, movedTo })
  await chat.flush(movedTo ?? threadId)
})

const returned = durable<{ threadId: string; messageId: string }>('chat-return', 'each', async ({ threadId, messageId }) => {
  const message = await threadService.message({ threadId, messageId })
  const metadata = message ? metadataOf(message) : {}
  if (!message || metadata.returned !== 'pending') return
  const question = await threadService.message({ threadId, messageId: String(metadata.answered) })
  const asked = (metadata.reportsTo ?? (question && metadataOf(question).asked)) as { agentId: string; threadId: string } | undefined
  if (asked) {
    const helper = (await threadService.whereOf(threadId)).agentId
    const name = (await db.selectFrom('agent').select('name').where('id', '=', helper).executeTakeFirst())?.name ?? 'The bot'
    const text = textOf(message).trim() || 'Nothing to add.'
    await inbox.receive({ botId: asked.agentId, where: asked.threadId, said: [{ ref: `${threadId}:${messageId}`, at: new Date(), author: name, text: `${name} answered (thread ${threadId}):\n\n${text}`, meta: { wake: true, silent: true, answer: { agentId: helper, threadId, question: question ? textOf(question).replace(`\n\n${DELEGATED}`, '') : '' } } }] })
  }
  await threadService.updateMetadata({ threadId, messageId, change: (each) => ({ ...each, returned: 'done' }) })
})

export const chat = {
  start(): void {
    discordBots.start()
    listen(({ name, target }) => { if (/^ask\.(done|declined|undone|expired)$/.test(name) && target?.id) void repost(target.id) })
    const sweep = () => void orgScope.each(() => chat.sweep()).catch((err: unknown) => log.warn({ event: 'chat.sweep_failed', error: messageOf(err) }))
    sweep()
    setInterval(sweep, SWEEP_MS).unref()
    listen(({ name }) => { if (name === 'agent.applied') sweep() })
  },


  async sweep(): Promise<void> {
    for (const threadId of await threadService.all()) {
      await nextTick()
      await chat.flush(threadId).catch((err: unknown) => log.warn({ event: 'chat.flush_failed', thread: threadId, error: messageOf(err) }))
    }
  },

  async send({ botId, place, text, card }: { botId: string; place: ThreadPlace; text: string; card?: CardSpec }): Promise<string> {
    const threadId = await threadService.placeThread({ botId, place })
    const messageId = await threadService.post({ threadId, botId, text, card })
    await pushService.replied(threadId)
    await chat.flush(threadId)
    return messageId
  },

  async refOf({ botId, place, messageId }: { botId: string; place: ThreadPlace; messageId: string }): Promise<string | undefined> {
    const message = await threadService.message({ threadId: await threadService.placeThread({ botId, place }), messageId })
    if (!message) return undefined
    const ref = metadataOf(message).ref
    if (typeof ref !== 'string') throw new HttpError(409, 'The first post on this incident hasn\'t reached the channel yet. Try again in a minute.', { param: 'incident' })
    return ref
  },

  async flush(threadId: string): Promise<void> {
    const outstanding = await threadService.outstanding(threadId)
    for (const messageId of outstanding.deliver) await deliver.send(threadId, { threadId, messageId })
    for (const messageId of outstanding.handoff) await handoff.send(threadId, { threadId, messageId })
    for (const messageId of outstanding.returned) await returned.send(threadId, { threadId, messageId })
    if (!outstanding.agents.length || await runs.answer(threadId)) return
    const known = await db.selectFrom('agent').select('id').where('id', 'in', outstanding.agents).execute()
    for (const { id } of known) await turn.send(`${threadId}:${id}`, { threadId, agentId: id })
  },
}

async function teamOf(botId: string): Promise<Map<string, string>> {
  const rows = await db.selectFrom('agent').select(['id', 'name']).execute()
  return new Map(rows.map((row) => [row.id, row.name]))
}

async function mayReach({ by, from, place, botId }: { by: unknown; from: string; place?: ThreadPlace; botId: string }): Promise<boolean> {
  if (place && place.platform !== 'web') return await inChannel({ place, botId }) || !!(await db.selectFrom('agent').select('shared').where('id', '=', botId).executeTakeFirst())?.shared
  const person = typeof by === 'string' ? await db.selectFrom(roster()).select(['id', 'email', 'role']).where('email', '=', by).where('removed_at', 'is', null).executeTakeFirst() : undefined
  const actor: Caller | undefined = person ?? await botService.ownerOf({ id: from }).catch(() => undefined)
  return !!actor && (await botService.visibleIds({ actor })).has(botId)
}

async function inChannel({ place, botId }: { place: ThreadPlace; botId: string }): Promise<boolean> {
  const channel = await db.selectFrom('channel').select('allowed').where('agent_id', '=', botId).where('kind', '=', place.platform as 'discord').where('status', '=', 'connected').executeTakeFirst()
  return !!channel && channel.allowed.split(',').includes(place.chat_id)
}

const metadataOf = (message: ChatMessage): Record<string, unknown> => (message.metadata ?? {}) as Record<string, unknown>

const textOf = (message: ChatMessage): string => replyText(message.parts)

const cardSpread = (message: ChatMessage): { card?: CardSpec } => {
  const card = cardIn(message)
  return card ? { card } : {}
}

const cardIn = (message: ChatMessage): CardSpec | undefined => {
  const part = replyOf(message.parts).reply.find((each) => each.type === SPEC_DATA_PART_TYPE)
  const data = part && 'data' in part ? part.data as { type?: string; spec?: unknown } : undefined
  return data?.type === 'flat' ? parseCard(data.spec) : undefined
}
