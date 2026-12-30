import { orgScope } from '../server/platform/org-scope.ts'
import * as z from 'zod'
import { sql, type Kysely, type Selectable } from 'kysely'
import { ApproveAsk, DeclineAsk, SnoozeAsk, ListAsks, type Ask } from '@openhut/common/asks/ask.ts'
import { chosenIn } from '@openhut/common/asks/chosen.ts'
import { isQuestion, isYes } from '@openhut/common/threads/typed.ts'
import { replyText } from '@openhut/common/threads/reply.ts'
import type { SendChat } from '@openhut/common/threads/thread.ts'
import { botService } from '../server/bots/bot-service.ts'
import { Origin } from '../plugins/inbox/routines.ts'
import { allowOnly, db } from '../server/platform/db.ts'
import type { Database } from '../server/platform/db-schema.ts'
import { emit, log } from '../server/platform/events.ts'
import { redactValues } from '../plugins/connections/redact.ts'
import { HttpError, messageOf } from '../server/platform/http-error.ts'
import { IdParams, listOf } from '../server/platform/responses.ts'
import { defineController, securityAccess } from '../server/platform/security-access.ts'
import { newId } from '../server/platform/secrets.ts'
import { who, type Caller } from '../server/team/identity.ts'
import { APP_PLATFORM, MCP_PLATFORM, AskDescription, defineTool, type AskKind, type Plugin, type Tool } from './plugin.ts'
import { plugins } from './plugins.ts'
import { main } from '../plugins/inbox/main.ts'
import { inbox } from '../plugins/inbox/inbox.ts'
import { threadService } from '../server/threads/thread-service.ts'
import type { CardElement, CardSpec } from '@openhut/common/cards/card.ts'
import { publicAddress } from '../server/platform/address.ts'
import { roster } from '../server/team/people.ts'

const SWEEP_MS = 60_000
const CARRY_ON_MS = 30 * 60_000
const UNATTENDED_MS = 24 * 60 * 60_000
const MISSING = 'That ask doesn\'t exist.'
const NEEDS_BUTTON = 'I can’t take a typed yes for this one. Please use the button on the card below.'
const YesCard = z.object({ typed_yes: z.literal(true), text: z.string().optional(), draft: z.string().optional(), actions: z.array(z.object({ label: z.string(), hint: z.string().optional(), reply: z.string() })) })
const TraceCard = z.object({ title: z.string(), actions: z.array(z.looseObject({ label: z.string(), reply: z.string() })) })
const RISKY = new RegExp([
  '\\b(pay|paid|payout|prepa(y|id)|charg|refund|reimburs|bill|invoic|buy|bought|purchas|order|book|checkout|spend|transfer|withdraw|deposit|donat|tip\\b|wire|money|discount|percent|dollar|buck|euro|pound|usd|eur|gbp)', '[$€£¥₹%]',
  '\\b((un)?subscri|renew|upgrad|downgrad|delet|remov|eras|wip|destroy|drop|purg|prun|clear|empty|empti|truncat|overwrit|replac|reset|revert|undo|revok|discard|trash|cancel|terminat|deactivat|uninstall|disconnect|archiv|kill|merg|forc|clos)',
  '\\b(roll(ing)?[ -]?back|shut(ting)?[ -]?down|get(ting)? rid)',
  '\\b(permi|access|allow|always|every ?time|ask(ing)? (me )?again|asking me|grant|approv|authori|invit|shar|public|publish|admin|role|owner|team|member)',
  '\\b(key|token|passw|passcode|pin\\b|code|secret|credential|sign(ed)?[ -]?(in|on|up)|log(ged)?[ -]?(in|on)|oauth|connect|2fa)',
  '\\d', '[^\\P{L}a-z]', '[¿¡]',
].join('|'), 'iu')
const ANSWER_LATER = 'The answer comes back to you as a message.'
const STATUSES = ['open', 'done', 'declined', 'expired', 'undone'] as const
const ANSWERS: Row['status'][] = ['done', 'declined']
const LISTED = 50
const SHOWN_MAX = 20_000
const FROM_MCP = `{"platform":"${MCP_PLATFORM}"%`
const answering = new Map<string, Promise<Ask>>()

type Row = Selectable<Database['ask']>
type Kind = AskKind<z.ZodObject, z.ZodObject | undefined>

export function ask({ kind, input, description, bot, origin }: { kind: string; input: unknown; description?: string; bot: { id: string }; origin: unknown }): Promise<string> {
  const run = kindOf(kind).auto ? asks.apply : asks.create
  return run({ botId: bot.id, kind, input, description: description ?? '', origin })
}

export const isAsk = (text: string): boolean => text.endsWith(ANSWER_LATER)

export const askIdIn = (text: string): string | undefined => isAsk(text) ? /\((ask_\w+)\)/.exec(text)?.[1] : undefined

export const asks = {
  async create({ botId, kind, input, description, origin, unattended = false }: { botId: string; kind: string; input: unknown; description: string; origin: unknown; unattended?: boolean }): Promise<string> {
    const { said, from, parsed } = checked({ kind, input, description, origin })
    const same = JSON.stringify(parsed)
    const now = Date.now()
    const person = await personFor({ botId, origin: from })
    const turn = await threadService.turnOf({ botId, origin: from })
    const wake_id = turn?.workId && turn.threadId === botId ? turn.askedId ?? null : null
    const about = turn?.threadId === botId ? turn.taskId ?? turn.askedId ?? null : null
    const open = await db.selectFrom('ask').selectAll().where('agent_id', '=', botId).where('kind', '=', kind).where('status', '=', 'open').where('input', '=', same).where('wake_id', 'is not distinct from', wake_id)
      .$if(from.platform === MCP_PLATFORM, (query) => query.where('origin', '=', JSON.stringify(from)))
      .$if(from.platform !== MCP_PLATFORM, (query) => query.where('origin', 'not like', FROM_MCP))
      .$if(anyone({ kind, input: same }), (query) => query.where('member_id', 'is not distinct from', person)).executeTakeFirst()
    const alone = unattended && from.platform !== MCP_PLATFORM
    const asked = { created_at: new Date(now), origin: JSON.stringify(from.platform === APP_PLATFORM ? { ...from, chat_id: from.chat_id.split('.')[0] } : from), wake_id, about, member_id: person, carry_on_at: alone ? new Date(now + CARRY_ON_MS) : null, expires_at: alone ? new Date(now + UNATTENDED_MS) : null }
    const row = open
      ? await db.updateTable('ask').set(asked).where('id', '=', open.id).returningAll().executeTakeFirstOrThrow()
      : await db.insertInto('ask').values({ id: newId('ask'), agent_id: botId, kind, input: same, title: await kindOf(kind).title({ botId, input: parsed }), why: said, ...asked }).returningAll().executeTakeFirstOrThrow()
    if (!open) emit({ name: 'ask.created', target: { type: 'ask', id: row.id, agentId: botId, kind } })
    const late = row.carry_on_at ? ' If nobody answers in 30 minutes, OpenHut tells you to carry on without it; they can still answer for 24 hours.' : ''
    const replies = kindOf(kind).replies
    const sent = replies ? `Sent "${row.title}" (${row.id}).` : `Asked for approval (${row.id}): ${row.title}. Nothing has changed yet.`
    const { owner_id } = await db.selectFrom('agent').select('owner_id').where('id', '=', botId).executeTakeFirstOrThrow()
    const whose = person === owner_id || (anyone(row) && (row.member_id || !replies)) ? 'their' : 'your owner\'s'
    return `${sent}${late} Tell the person in one line that it waits for ${whose} ${replies ? 'answer' : 'approval'} on the card below or in OpenHut, then stop. ${ANSWER_LATER}`
  },

  async apply({ botId, kind, input, description, origin }: { botId: string; kind: string; input: unknown; description: string; origin: unknown }): Promise<string> {
    const { said, from, parsed } = checked({ kind, input, description, origin })
    const found = kindOf(kind)
    if (!found.auto) throw new HttpError(500, `The ask ${kind} needs approval.`)
    const actor = await botService.ownerOf({ id: botId })
    const before = await found.auto.before({ botId })
    const id = newId('ask')
    const title = await found.title({ botId, input: parsed, applied: true })
    const note = await found.run({ actor, ask: { id, agentId: botId, input: parsed, description: said, origin: from }, answer: found.answer ? parsed : undefined })
    await db.insertInto('ask').values({ id, agent_id: botId, kind, input: JSON.stringify({ ...parsed, before }), title, why: said, origin: JSON.stringify(from), status: 'done', answered_at: new Date(), reply: `Done: ${title}.` }).execute()
    emit({ name: 'ask.done', actor, target: { type: 'ask', id, agentId: botId, kind }, properties: { auto: true } })
    return `Done: ${title}. It's in effect now; your owner can undo it in OpenHut.${note ? ` ${note}` : ''} Tell the chat in one line what you changed.`
  },

  async undo({ actor, id }: { actor: Caller; id: string }): Promise<Ask> {
    const row = await owned({ actor, id })
    const kind = kinds()[row.kind]
    if (!kind?.auto) throw new HttpError(409, 'This change can\'t be undone here.')
    if (row.status === 'undone') return askOf(row)
    if (row.status !== 'done') throw new HttpError(409, 'Only a change that was made can be undone.')
    const { before, ...input } = JSON.parse(row.input) as Record<string, unknown>
    await kind.auto.undo({ actor, ask: { ...askFor(row), input }, before: before && typeof before === 'object' ? before as Record<string, unknown> : {} })
    const done = await db.updateTable('ask').set({ status: 'undone', answered_at: new Date(), reply: `Your owner undid this: ${row.title}. It's back to how it was before.` }).where('id', '=', row.id).where('status', '=', 'done').returningAll().executeTakeFirst()
    if (!done) return askOf(await db.selectFrom('ask').selectAll().where('id', '=', row.id).executeTakeFirstOrThrow())
    await tell(done)
    emit({ name: 'ask.undone', actor, target: { type: 'ask', id: row.id, agentId: row.agent_id, kind: row.kind } })
    return askOf(done)
  },

  approve({ actor, id, answer }: { actor: Caller; id: string; answer?: unknown }): Promise<Ask> {
    const changed = () => void threadService.waitingChanged(id)
    return oneAtATime({ id, work: () => approving({ actor, id, answer, onStart: changed }) }).catch((error: unknown) => {
      changed()
      throw error
    })
  },

  // Publishing an app takes a while after the person pressed the button. Nobody is waited for then.
  answering: (id: string): boolean => answering.has(id),

  async typedYes({ actor, threadId, body }: { actor: Caller; threadId: string; body: SendChat }): Promise<boolean> {
    const { message, typedAfter, replyTo, trigger } = body
    if (!typedAfter || replyTo || trigger !== 'submit-message' || !message?.parts.every((part) => part.type === 'text') || !isYes(replyText(message.parts))) return false
    await sweep()
    const last = await threadService.lastAsked(threadId)
    if (last?.messageId !== typedAfter) return false
    const [row, ...others] = await openIn({ actor, threadId })
    if (!row || others.length || last.earlier.includes(row.id) || !await isYours({ actor, row })) return false
    const doubt = last.text.includes('?') || last.text === NEEDS_BUTTON || RISKY.test(last.text)
    const reply = doubt ? undefined : plainYes(row)
    await threadService.sayOnly({ actor, id: threadId, message, ...reply === undefined && { reply: { text: NEEDS_BUTTON, ask: row.id } } })
    if (reply !== undefined) await asks.approve({ actor, id: row.id, answer: { reply } })
    return true
  },

  decline({ actor, id, note }: { actor: Caller; id: string; note?: string }): Promise<Ask> {
    return oneAtATime({ id, work: () => declining({ actor, id, note }) })
  },

  // An open ask that something else has settled: a newer one replaced it, or a person did it another way.
  async close({ kind, where, status, note }: { kind: string; where: (input: Record<string, unknown>) => boolean; status: 'done' | 'expired'; note: string }): Promise<void> {
    const open = await db.selectFrom('ask').selectAll().where('kind', '=', kind).where('status', '=', 'open').execute()
    for (const row of open.filter(({ input }) => where(JSON.parse(input)))) {
      await db.updateTable('ask').set({ status, note, told: true, answered_at: new Date() }).where('id', '=', row.id).where('status', '=', 'open').execute()
      emit({ name: `ask.${status}`, target: { type: 'ask', id: row.id, agentId: row.agent_id, kind } })
    }
  },

  async typed({ botId, threadId, personId, text, at, replyTo, edited }: { botId: string; threadId: string; personId: string; text: string; at: Date; replyTo?: string; edited?: SendChat['edited'] }): Promise<void> {
    if (!replyTo && isQuestion(text)) return
    const open = await db.selectFrom('ask').selectAll().where('agent_id', '=', botId).where('status', '=', 'open').where('wake_id', 'is', null)
      .where((eb) => eb.or([eb('snoozed_until', 'is', null), eb('snoozed_until', '<=', new Date())])).execute()
    const here = open.filter((row) => kinds()[row.kind]?.replies && threadOf(row) === threadId)
    const actor = here.length ? await db.selectFrom(roster()).select(['id', 'email', 'role']).where('id', '=', personId).where('removed_at', 'is', null).executeTakeFirst() : undefined
    if (!actor) return
    const yours = await Promise.all(here.map((row) => isYours({ actor, row })))
    const [row, ...others] = here.filter((_, index) => yours[index])
    if (!row || others.length || !await askedAbove({ threadId, id: row.id, replyTo })) return
    const theirs = edited?.ask === row.id ? ` They changed your draft on the card first, so use their version:\n\n${edited.draft}` : ''
    const reply = `OpenHut took this message as ${actor.email}'s answer to "${row.title}". If it isn't one, answer it and ask again.${theirs}`
    const done = await oneAtATime({ id: row.id, work: () => answered({ actor, row, status: 'done', set: { member_id: actor.id, note: text, reply, told: true } }) })
    if (done.note !== text) return
    await threadService.add({ threadId, messages: [{
      id: threadService.inboundId({ threadId, at: new Date(at.getTime() - 1), ref: row.id }), role: 'user', parts: [{ type: 'text', text: noteOf({ row: { ...row, status: 'done', reply }, open: [] }) }],
      metadata: { author: 'OpenHut', to: [botId], wake: true, silent: true, ask: row.id, personId },
    }] })
  },

  async get({ actor, id }: { actor: Caller; id: string }): Promise<Ask> {
    return askOf(await owned({ actor, id }))
  },

  async view({ actor, id }: { actor: Caller; id: string }): Promise<Ask> {
    await sweep()
    const row = await db.selectFrom('ask').selectAll().where('id', '=', id).executeTakeFirst()
    if (!row) throw new HttpError(404, MISSING)
    await botService.requireVisible({ actor, id: row.agent_id })
    if (await sees({ actor, row })) return shown({ row, yours: await isYours({ actor, row }), people: await answerers([row]) })
    if (!ANSWERS.includes(row.status) || originOf(row).platform === MCP_PLATFORM) throw new HttpError(404, MISSING)
    return traceOf({ row, people: await answerers([row]) })
  },

  async list({ actor, botId }: { actor: Caller; botId: string }): Promise<Ask[]> {
    await sweep()
    const owner = (await botService.find({ id: botId })).owner === actor.email
    const cards = Object.entries(kinds()).flatMap(([name, kind]) => kind.replies ? [name] : [])
    const latest = db.selectFrom('ask').selectAll().where('agent_id', '=', botId).orderBy((eb) => eb('status', '=', 'open'), 'desc').orderBy('created_at', 'desc').orderBy('id', 'desc').limit(LISTED)
    const rows = await latest.where((eb) => eb.or([eb('kind', 'not in', ['', ...cards]), eb('member_id', '=', actor.id), ...owner ? [eb('member_id', 'is', null)] : []])).execute()
    const others = await latest.where('kind', 'in', ['', ...cards]).where('member_id', '!=', actor.id).where('status', 'in', ANSWERS).where('origin', 'not like', FROM_MCP).execute()
    const people = await answerers([...rows, ...others])
    const mine = await Promise.all(rows.map(async (row) => shown({ row, yours: await isYours({ actor, row }), people })))
    return [...mine, ...others.map((row) => traceOf({ row, people }))].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
  },

  async snooze({ actor, id, snoozedUntil }: SnoozeAsk & { actor: Caller; id: string }): Promise<Ask> {
    const row = await owned({ actor, id })
    if (!await isYours({ actor, row })) throw new HttpError(404, MISSING)
    if (snoozedUntil && row.expires_at && Date.parse(snoozedUntil) >= row.expires_at.getTime()) throw new HttpError(400, 'This request expires before then.')
    const saved = await db.updateTable('ask').set({ snoozed_until: snoozedUntil }).where('id', '=', id)
      .where('status', '=', 'open').where('member_id', 'is not distinct from', row.member_id).returningAll().executeTakeFirst()
    if (!saved) throw new HttpError(409, 'This question changed. Check Inbox again.')
    emit({ name: 'ask.updated', actor, target: { type: 'ask', id, agentId: row.agent_id, kind: row.kind } })
    return shown({ row: saved, yours: true })
  },

  async waiting({ actor, includeSnoozed = false }: { actor: Caller; includeSnoozed?: boolean }): Promise<Ask[]> {
    await sweep()
    return (await answerable({ actor, includeSnoozed })).map((row) => shown({ row, yours: true }))
  },

  async waitingBots({ actor }: { actor: Caller }): Promise<Set<string>> {
    return new Set((await answerable({ actor })).filter((row) => !answering.has(row.id)).map((row) => row.agent_id))
  },

  async inChat({ botId, threadId = botId, wakeId = null, since }: { botId: string; threadId?: string; wakeId?: string | null; since: Date }): Promise<string[]> {
    const rows = await db.selectFrom('ask').select(['id', 'origin']).where('agent_id', '=', botId).where('wake_id', 'is not distinct from', wakeId).where('created_at', '>=', since).orderBy('created_at').execute()
    const ids: string[] = []
    for (const row of rows) {
      const origin = originOf(row)
      if (origin.platform === MCP_PLATFORM) continue
      const where = await inbox.whereOf({ botId, origin })
      if ((typeof where === 'string' ? where : await threadService.placed(where)) === threadId) ids.push(row.id)
    }
    return ids
  },

  async result({ actor, id }: { actor: Caller; id: string }): Promise<{ status: Row['status']; title: string; reply: string | null }> {
    await sweep()
    const row = await db.selectFrom('ask').selectAll().where('id', '=', id).executeTakeFirst()
    const origin = row && originOf(row)
    if (!row || origin?.platform !== MCP_PLATFORM || origin.chat_id !== actor.id) throw new HttpError(404, MISSING)
    await botService.requireUse({ actor, id: row.agent_id })
    return { status: row.status, title: row.title, reply: row.reply }
  },

  async cards(ids: string[]): Promise<{ id: string; card: CardSpec }[]> {
    if (!ids.length) return []
    const rows = await db.selectFrom('ask').selectAll().where('id', 'in', ids).execute()
    return ids.flatMap((id) => rows.filter((row) => row.id === id).map((row) => ({ id, card: askCard(row) })))
  },

  async choose({ actor, id, choice }: { actor: Caller; id: string; choice: string }): Promise<Ask> {
    const row = await db.selectFrom('ask').selectAll().where('id', '=', id).executeTakeFirst()
    if (!row) throw new HttpError(404, MISSING)
    if (choice === 'undo') return asks.undo({ actor, id })
    if (choice === 'decline') return asks.decline({ actor, id })
    const picked = choicesOf(row).find((each) => each.id === choice)
    if (!picked || picked.answer === undefined) throw new HttpError(409, 'That choice isn\'t on this ask any more. Open it in OpenHut.')
    return asks.approve({ actor, id, answer: picked.answer ?? undefined })
  },

  async keepPost({ id, post }: { id: string; post: ChannelPost }): Promise<void> {
    const row = await db.selectFrom('ask').select('posted').where('id', '=', id).executeTakeFirst()
    const kept = postsOf(row?.posted ?? null)
    await db.updateTable('ask').set({ posted: JSON.stringify([...kept, post]) }).where('id', '=', id).execute()
  },

  async posts(id: string): Promise<{ posts: ChannelPost[]; card?: CardSpec }> {
    const row = await db.selectFrom('ask').selectAll().where('id', '=', id).executeTakeFirst()
    return row ? { posts: postsOf(row.posted), card: askCard(row) } : { posts: [] }
  },

  sweep,
}

export type ChannelPost = { agentId: string; place: { platform: string; chat_id: string; thread_id?: string; chat_name: string; url?: string }; ref: string }

type Choice = { id: string; label: string; style?: 'primary' | 'danger'; answer?: unknown }

const ANSWERED: Record<string, string> = { done: 'Approved', declined: 'Declined', expired: 'Expired: nobody answered in time', undone: 'Undone' }
const SECRET = /"secret":\s*true/

function choicesOf(row: Row): Choice[] {
  const kind = kinds()[row.kind]
  if (!kind) return []
  const input = JSON.parse(row.input) as Record<string, unknown>
  if (applied(row)) return [{ id: 'undo', label: 'Undo', answer: null }]
  if (row.status !== 'open') return []
  const decline = { id: 'decline', label: 'Decline', answer: null }
  if (kind.replies) {
    const actions = z.array(z.object({ label: z.string(), reply: z.string(), recommended: z.boolean().optional() })).safeParse(input.actions).data ?? []
    const draft = typeof input.draft === 'string' ? input.draft : ''
    return actions.map((action, index) => ({ id: `pick${index}`, label: action.label.slice(0, 75), ...action.recommended && { style: 'primary' as const }, answer: { reply: action.reply.replaceAll('{draft}', draft) } }))
  }
  if (row.kind === 'call_tool') return [{ id: 'approve', label: 'Allow', style: 'primary', answer: {} }, { id: 'always', label: 'Always allow', answer: { always: true } }, decline]
  const answer = kind.answer
  const secret = answer && SECRET.test(JSON.stringify(z.toJSONSchema(answer, { io: 'input' })))
  const proposed = answer ? answer.safeParse(input) : { success: true as const, data: undefined }
  return [...!secret && proposed.success ? [{ id: 'approve', label: 'Approve', style: 'primary' as const, answer: proposed.data ?? null }] : [], decline]
}

function applied(row: Row): boolean {
  return row.status === 'done' && !!kinds()[row.kind]?.auto && 'before' in (JSON.parse(row.input) as object)
}

function askCard(row: Row): CardSpec {
  const input = JSON.parse(row.input) as Record<string, unknown>
  const choices = choicesOf(row)
  const replies = !!kinds()[row.kind]?.replies
  const word = replies && row.status === 'done' ? 'Answered' : ANSWERED[row.status] ?? row.status
  const answered = row.status === 'open' || applied(row) ? undefined : row.note ? `${word.split(':')[0]}: ${row.note}` : word
  const elements: Record<string, CardElement> = {}
  const children: string[] = []
  const add = (id: string, element: CardElement) => { elements[id] = element; children.push(id) }
  const draft = row.status === 'open' && typeof input.draft === 'string' ? input.draft : undefined
  if (typeof input.text === 'string' && input.text) add('text', { type: 'Text', props: { content: input.text.slice(0, 3000) } })
  if (draft) add('draft', { type: 'Text', props: { content: draft.slice(0, 3000) } })
  if (answered) add('answered', { type: 'Meta', props: { icon: 'check', text: answered.slice(0, 300) } })
  const buttons = choices.map((choice) => `b-${choice.id}`)
  for (const choice of choices) elements[`b-${choice.id}`] = { type: 'Button', props: { id: `ask:${row.id}:${choice.id}`, label: choice.label, ...choice.style && { style: choice.style } } }
  elements.open = { type: 'LinkButton', props: { label: 'Open in OpenHut', url: `${publicAddress()}/inbox` } }
  add('actions', { type: 'Actions', props: {}, children: [...buttons, 'open'] })
  const status = answered ? (row.status === 'done' ? 'done' : 'info') : row.status === 'done' ? 'done' : 'needs_you'
  elements.card = { type: 'Card', props: { title: row.title.slice(0, 150), ...!replies && { subtitle: row.why.slice(0, 300) }, status }, children }
  return { root: 'card', elements }
}

function postsOf(raw: string | null): ChannelPost[] {
  try { return raw ? JSON.parse(raw) as ChannelPost[] : [] } catch { return [] }
}

export function asksPlugin(list: Plugin[]): Plugin {
  const names = list.flatMap((plugin) => Object.keys(plugin.asks ?? {}))
  const clash = names.find((name, index) => names.indexOf(name) !== index)
  if (clash) throw new HttpError(500, `Two plugins define the ask ${clash}.`)
  const tools: Record<string, Tool> = Object.fromEntries(list.flatMap((plugin) => Object.entries(plugin.asks ?? {})).flatMap(([name, kind]) => kind.tool ? [[name, toolOf({ name, kind, description: kind.tool })]] : []))
  return {
    name: 'asks',
    migrate: createTables,
    routes: () => ({ '/api/asks': controller }),
    tools,
    afterTurn: async ({ botId, threadId, wakeId, since }) => {
      const ids = await asks.inChat({ botId, threadId, wakeId, since })
      return ids.length ? { type: 'data-asks', data: ids } : undefined
    },
    start: () => {
      void orgScope.each(forgetSecrets).catch((err: unknown) => log.warn({ event: 'ask.forget_failed', error: messageOf(err) }))
      setInterval(() => void orgScope.each(sweep).catch((err: unknown) => log.warn({ event: 'ask.sweep_failed', error: messageOf(err) })), SWEEP_MS).unref()
    },
  }
}

export async function forgetSecrets(): Promise<void> {
  const names = Object.entries(kinds()).flatMap(([name, kind]) => Object.values(kind.input.shape).some(isSecret) ? [name] : [])
  await forget(await db.selectFrom('ask').selectAll().where('status', '!=', 'open').where('kind', 'in', names).execute())
}

async function forget(rows: Row[]): Promise<void> {
  for (const row of rows) {
    const input = JSON.stringify(withoutSecrets(row))
    if (input !== row.input) await db.updateTable('ask').set({ input }).where('id', '=', row.id).execute()
  }
}

function withoutSecrets({ kind, input }: Pick<Row, 'kind' | 'input'>): Record<string, unknown> {
  const shape = kinds()[kind]?.input.shape
  if (!shape) return {}
  return Object.fromEntries(Object.entries(JSON.parse(input) as Record<string, unknown>).flatMap(([key, value]) => {
    if (!isSecret(shape[key])) return [[key, value]]
    return value && typeof value === 'object' ? [[key, redactValues(value)]] : []
  }))
}

function isSecret(field: z.core.$ZodType | undefined): boolean {
  return !!field && z.globalRegistry.get(field)?.secret === true
}

function toolOf({ name, kind, description }: { name: string; kind: Kind; description: string }): Tool {
  if (kind.auto) return defineTool({
    description,
    input: { description: AskDescription, ...kind.input.shape },
    run: async ({ description, ...input }, { bot, origin }) => asks.apply({ botId: bot.id, kind: name, input, description: String(description), origin }),
  })
  return defineTool({
    description: `${description} ${kind.replies ? 'They answer' : `${kind.anyone ? 'A person' : 'Your owner'} approves it`} in OpenHut first: the call returns at once, and the answer comes back to you as a message.`,
    input: { description: AskDescription, ...kind.input.shape },
    run: async ({ description, ...input }, { bot, origin }) => asks.create({ botId: bot.id, kind: name, input, description: String(description), origin }),
  })
}

function checked({ kind, input, description, origin }: { kind: string; input: unknown; description: string; origin: unknown }): { said: string; from: Origin; parsed: Record<string, unknown> } {
  const said = AskDescription.safeParse(description)
  if (!said.success) throw new HttpError(400, said.error.issues[0]?.message ?? 'Add a description.')
  const from = z.safeParse(Origin, origin)
  if (!from.success) throw new HttpError(400, 'You can only ask from a chat you\'re in.')
  const parsed = kindOf(kind).input.safeParse(input)
  if (!parsed.success) throw new HttpError(400, `That ask isn't valid. ${z.prettifyError(parsed.error)}`)
  return { said: said.data, from: from.data, parsed: parsed.data }
}

async function approving({ actor, id, answer, onStart }: { actor: Caller; id: string; answer?: unknown; onStart: () => void }): Promise<Ask> {
  const row = await owned({ actor, id })
  if (row.status !== 'open') return askOf(row)
  const kind = kinds()[row.kind]
  if (!kind) throw new HttpError(409, 'OpenHut can\'t do this kind of ask any more.')
  const input = JSON.parse(row.input) as Record<string, unknown>
  const given = kind.answer ? kind.answer.safeParse(answer ?? pick({ from: input, keys: Object.keys(kind.answer.shape) })) : undefined
  if (given && !given.success) throw new HttpError(400, `That answer isn't valid. ${z.prettifyError(given.error)}`)
  const edits = given?.data ? pick({ from: given.data, keys: Object.keys(kind.input.shape) }) : {}
  const final = { ...input, ...edits }
  const title = await Promise.resolve().then(() => kind.title({ botId: row.agent_id, input: final, applied: true })).catch(() => row.title)
  onStart()
  const note = await kind.run({ actor, ask: { ...askFor(row), input: final }, answer: given?.data })
  const set = kind.replies ? { member_id: actor.id, note: note || null, reply: `${actor.email} answered "${title}":\n\n${note || ''}` } : { reply: `Approved and done: ${title}.${note ? ` ${note}` : ''}` }
  return answered({ actor, row, status: 'done', set: { input: JSON.stringify(final), title, ...set } })
}

async function declining({ actor, id, note }: { actor: Caller; id: string; note?: string }): Promise<Ask> {
  const row = await owned({ actor, id })
  if (row.status !== 'open') return askOf(row)
  const said = note?.trim() || null
  const kind = kinds()[row.kind]
  await kind?.declined?.({ actor, ask: askFor(row) })
  const head = kind?.replies ? `${actor.email} dismissed "${row.title}" without picking an answer.` : `Not approved: ${row.title}.`
  const next = said ? `They said: "${said}" If they want it done differently, change it and ask again.` : 'Nothing changed. Don\'t ask again unless they bring it up.'
  return answered({ actor, row, status: 'declined', set: { ...kind?.replies && { member_id: actor.id }, note: said, reply: `${head} ${next}` } })
}

async function openIn({ actor, threadId }: { actor: Caller; threadId: string }): Promise<Row[]> {
  const botId = await threadService.botIdOf(threadId)
  const jobs = await db.selectFrom('thread').select('id').where('agent_id', '=', botId).where('channel', '=', 'web').execute()
  const chats = new Set([botId, ...jobs.map((each) => each.id)])
  const isHere = ({ platform, chat_id }: Origin) => platform === APP_PLATFORM && chats.has(chat_id.split('.')[0] ?? '')
  const rows = await db.selectFrom('ask').selectAll().where('status', '=', 'open').where('origin', 'not like', FROM_MCP).execute()
  const drawn = await Promise.all(rows.map(async (row) => isHere(originOf(row)) || (threadId === botId && row.agent_id === botId && await sees({ actor, row }))))
  return rows.filter((_, index) => drawn[index])
}

async function sees({ actor, row }: { actor: Caller; row: Row }): Promise<boolean> {
  if (!kinds()[row.kind]?.replies || row.member_id === actor.id) return true
  return row.member_id === null && (await botService.find({ id: row.agent_id })).owner === actor.email
}

function plainYes(row: Row): string | undefined {
  if (!kinds()[row.kind]?.replies) return undefined
  const { success, data } = YesCard.safeParse(JSON.parse(row.input))
  if (!success || data.draft !== undefined) return undefined
  const words = [row.title, row.why, data.text ?? '', ...data.actions.flatMap((each) => [each.label, each.hint ?? '', each.reply])].join('\n')
  const [yes, ...more] = data.actions.filter((each) => /^yes\b/i.test(each.label))
  return yes && !more.length && !RISKY.test(words) ? yes.reply : undefined
}

function oneAtATime({ id, work }: { id: string; work: () => Promise<Ask> }): Promise<Ask> {
  const run = (answering.get(id) ?? Promise.resolve()).catch(() => undefined).then(work)
  answering.set(id, run)
  return run.finally(() => { if (answering.get(id) === run) answering.delete(id) })
}

async function answered({ actor, row, status, set }: { actor?: Caller; row: Row; status: 'done' | 'declined'; set: Partial<Pick<Row, 'input' | 'title' | 'note' | 'reply' | 'member_id' | 'told'>> }): Promise<Ask> {
  const done = await db.updateTable('ask').set({ ...set, input: JSON.stringify(withoutSecrets({ kind: row.kind, input: set.input ?? row.input })), status, answered_at: new Date() }).where('id', '=', row.id).where('status', '=', 'open').returningAll().executeTakeFirst()
  if (!done) return askOf(await db.selectFrom('ask').selectAll().where('id', '=', row.id).executeTakeFirstOrThrow())
  if (!done.told) await tell(done)
  emit({ name: `ask.${status}`, actor, target: { type: 'ask', id: row.id, agentId: row.agent_id, kind: row.kind } })
  return askOf(done)
}

async function sweep(): Promise<void> {
  const names = Object.keys(kinds())
  const now = new Date()
  const unanswered = await db.updateTable('ask').set({ carry_on_at: null }).where('status', '=', 'open').where('carry_on_at', '<=', now).returningAll().execute()
  const late = await db.updateTable('ask').set({ status: 'expired', answered_at: now }).where('status', '=', 'open').where('expires_at', '<=', now).returningAll().execute()
  const gone = await db.updateTable('ask').set((eb) => ({ status: 'expired', answered_at: now, reply: sql<string>`${eb.ref('title')} || ${' didn\'t happen: OpenHut can\'t do this kind of ask any more.'}` }))
    .where('status', '=', 'open').where('kind', 'not in', names.length ? names : ['']).returningAll().execute()
  await forget([...late, ...gone])
  const pending = await db.selectFrom('ask').selectAll().where('wake_id', 'is not', null).where('told', '=', false).where('status', 'in', ['done', 'declined', 'expired']).execute()
  for (const row of [...unanswered, ...gone.filter(row => !row.wake_id), ...pending]) await tell(row)
  for (const row of [...late, ...gone]) emit({ name: 'ask.expired', target: { type: 'ask', id: row.id, agentId: row.agent_id, kind: row.kind } })
}

async function tell(row: Row): Promise<void> {
  const origin = originOf(row)
  if (origin.platform === MCP_PLATFORM) return
  const open = await db.selectFrom('ask').select('title').where('agent_id', '=', row.agent_id).where('status', '=', 'open').where('origin', '=', row.origin).where('wake_id', 'is not distinct from', row.wake_id).where('id', '!=', row.id).execute()
  const from = row.about ?? (origin.platform === APP_PLATFORM && origin.chat_id === row.agent_id ? await threadService.askedFor({ botId: row.agent_id, askId: row.id }) : undefined)
  const about = from && await threadService.askedIn({ botId: row.agent_id, about: from, answered: row.status !== 'open' })
  const own = !from && row.status !== 'open' && !open.length && await threadService.threadOfOrigin({ botId: row.agent_id, origin })
  if (own) await threadService.waitedFor({ botId: row.agent_id, id: own })
  if (row.wake_id && origin.platform === APP_PLATFORM && origin.chat_id === row.agent_id) {
    await main.receive({ kind: 'decision', botId: row.agent_id, askId: row.id, wakeId: row.wake_id, status: row.status,
      at: new Date(row.answered_at ?? row.created_at), text: noteOf({ row, open }), personId: row.member_id ?? undefined, person: byPerson(row) })
      .catch((err: unknown) => log.warn({ event: 'ask.tell_failed', ask: row.id, error: messageOf(err) }))
    return
  }
  const said = [{ ref: `${row.id}${row.status}`, at: new Date(row.answered_at ?? Date.now()), author: 'OpenHut', text: noteOf({ row, open }), meta: { wake: true, silent: true, ask: row.id, origin, ...about && { about }, ...byPerson(row) && { person: true }, ...row.member_id && { personId: row.member_id } } }]
  await inbox.receive({ botId: row.agent_id, where: await inbox.whereOf({ botId: row.agent_id, origin }), said })
    .catch((err: unknown) => log.warn({ event: 'ask.tell_failed', ask: row.id, error: messageOf(err) }))
}

const byPerson = ({ status }: Row): boolean => status === 'done' || status === 'declined'

function noteOf({ row, open }: { row: Row; open: { title: string }[] }): string {
  if (row.status === 'open') return `Nobody has answered yet: ${row.title}. Carry on without it, and say in your report that it needs your owner's OK. They can still answer for a day, and the answer comes to you as a message.`
  const waiting = open.length ? `\n\nStill waiting for: ${open.map((each) => each.title).join('; ')}.` : ''
  if (kinds()[row.kind]?.replies) return `${row.reply}${waiting}\n\nCarry on with the job. An answer isn't permission: if an action asks first, call the tool and OpenHut asks.`
  const head = row.status === 'expired' ? '' : 'Your owner answered your ask:\n- '
  const next = row.status === 'done' || row.status === 'undone' ? 'Tell the chat in a line or two what changed, with the final values if they differ from what you asked for, then carry on with the job.' : 'Carry on with the job.'
  return `${head}${row.reply ?? row.title}${waiting}\n${next}`
}

async function owned({ actor, id }: { actor: Caller; id: string }): Promise<Row> {
  await sweep()
  const row = await db.selectFrom('ask').selectAll().where('id', '=', id).executeTakeFirst()
  if (!row) throw new HttpError(404, MISSING)
  await requireAnswer({ actor, row })
  return row
}

async function requireAnswer({ actor, row }: { actor: Caller; row: Row }): Promise<void> {
  if (anyone(row)) await botService.requireUse({ actor, id: row.agent_id })
  else await botService.requireOwner({ actor, id: row.agent_id })
  if (kinds()[row.kind]?.replies && !await isFor({ actor, row })) throw new HttpError(404, MISSING)
}

async function answerable({ actor, includeSnoozed = false }: { actor: Caller; includeSnoozed?: boolean }): Promise<Row[]> {
  const rows = await db.selectFrom('ask').selectAll().where('status', '=', 'open')
    .$if(!includeSnoozed, query => query.where(eb => eb.or([eb('snoozed_until', 'is', null), eb('snoozed_until', '<=', new Date())])))
    .orderBy('created_at', 'desc').orderBy('id', 'desc').execute()
  const may = await Promise.all(rows.map((row) => isYours({ actor, row })))
  return rows.filter((_, index) => may[index])
}

async function isYours({ actor, row }: { actor: Caller; row: Row }): Promise<boolean> {
  return row.status === 'open' && await isFor({ actor, row }) && canAnswer({ actor, row })
}

async function isFor({ actor, row }: { actor: Caller; row: Row }): Promise<boolean> {
  if (row.member_id && anyone(row)) return row.member_id === actor.id
  return (await botService.find({ id: row.agent_id })).owner === actor.email
}

async function personFor({ botId, origin }: { botId: string; origin: Origin }): Promise<string | null> {
  const id = await threadService.talkingTo({ botId, origin })
  const person = id && await db.selectFrom(roster()).select(['id', 'email', 'role']).where('id', '=', id).where('removed_at', 'is', null).executeTakeFirst()
  return person && (await botService.visibleIds({ actor: person })).has(botId) ? person.id : null
}

async function canAnswer({ actor, row }: { actor: Caller; row: Row }): Promise<boolean> {
  const input = JSON.parse(row.input) as Record<string, unknown>
  const { agent: bot } = input
  if (kinds()[row.kind]?.possible?.({ actor, input }) === false) return false
  try {
    await requireAnswer({ actor, row })
    if (typeof bot === 'string') await botService.requireOwner({ actor, id: (await botService.named({ from: row.agent_id, name: bot })).id })
    return true
  } catch (err) {
    if (err instanceof HttpError) return false
    throw err
  }
}

function anyone(row: Pick<Row, 'kind' | 'input'>): boolean {
  return kinds()[row.kind]?.anyone?.(JSON.parse(row.input)) ?? false
}

function kinds(): Record<string, Kind> {
  return Object.fromEntries(plugins().flatMap((plugin) => Object.entries(plugin.asks ?? {})))
}

function kindOf(name: string): Kind {
  const kind = kinds()[name]
  if (!kind) throw new HttpError(500, `No plugin defines the ask ${name}.`)
  return kind
}

function pick({ from, keys }: { from: Record<string, unknown>; keys: string[] }): Record<string, unknown> {
  return Object.fromEntries(keys.filter((key) => from[key] !== undefined).map((key) => [key, from[key]]))
}

function askFor(row: Row) {
  return { id: row.id, agentId: row.agent_id, input: JSON.parse(row.input) as Record<string, unknown>, description: row.why, origin: originOf(row) }
}

async function askedAbove({ threadId, id, replyTo }: { threadId: string; id: string; replyTo?: string }): Promise<boolean> {
  const above = (await threadService.messages(threadId)).findLast(({ message }) => replyTo ? message.id === replyTo : message.role === 'assistant')
  return !!above?.message.parts.some((part) => part.type === 'data-asks' && Array.isArray(part.data) && part.data.includes(id))
}

function threadOf(row: Pick<Row, 'origin' | 'agent_id'>): string | null {
  const origin = originOf(row)
  if (origin.platform !== APP_PLATFORM) return null
  const id = origin.chat_id.split('.')[0] ?? ''
  return id.startsWith('th_') ? id : row.agent_id
}

function originOf(row: Pick<Row, 'origin'>): Origin {
  return JSON.parse(row.origin) as Origin
}

async function askOf(row: Row): Promise<Ask> {
  return shown({ row, people: await answerers([row]) })
}

async function answerers(rows: Row[]): Promise<Map<string, string>> {
  const ids = rows.flatMap((row) => row.member_id && ANSWERS.includes(row.status) && kinds()[row.kind]?.replies ? [row.member_id] : [])
  if (!ids.length) return new Map()
  const people = new Map((await db.selectFrom(roster()).select(['id', 'email']).where('id', 'in', ids).execute()).map((each) => [each.id, each.email]))
  return new Map(rows.flatMap((row) => { const email = ids.includes(row.member_id ?? '') && people.get(row.member_id ?? ''); return email ? [[row.id, email]] : [] }))
}

function traceOf({ row, people }: { row: Row; people: Map<string, string> }): Ask {
  const { title, actions } = TraceCard.safeParse(JSON.parse(row.input)).data ?? {}
  const label = chosenIn({ actions, note: row.status === 'done' ? row.note : null })
  const note = actions?.find((each) => each.label === label)?.reply ?? null
  return { ...shown({ row, yours: false, people }), description: '', input: { title, actions }, note }
}

// An answered push can hold megabytes of files, and every open screen loads the bot's list again.
function clipped(input: Record<string, unknown>): Record<string, unknown> {
  return JSON.parse(JSON.stringify(input), (_key, value: unknown) => typeof value === 'string' && value.length > SHOWN_MAX ? `${value.slice(0, SHOWN_MAX)}…` : value) as Record<string, unknown>
}

function shown({ row, yours, people }: { row: Row; yours?: boolean; people?: Map<string, string> }): Ask {
  const answeredBy = people?.get(row.id)
  const answer = kinds()[row.kind]?.answer
  const form = answer && row.status === 'open' ? z.toJSONSchema(answer, { io: 'input' }) : undefined
  return {
    id: row.id, object: 'ask', kind: row.kind, agentId: row.agent_id, title: row.title, description: row.why, input: row.status === 'open' ? withoutSecrets(row) : clipped(withoutSecrets(row)),
    ...yours && row.snoozed_until && { snoozedUntil: row.snoozed_until.toISOString() },
    status: row.status, note: row.note, anyone: anyone(row), ...yours !== undefined && { yours }, threadId: threadOf(row), ...form && { form }, createdAt: row.created_at.toISOString(), answeredAt: row.answered_at ? new Date(row.answered_at).toISOString() : null, ...answeredBy && { answeredBy },
  }
}

const controller = defineController(async (app) => {
  app.get('/', { config: { security: securityAccess.member() }, schema: { querystring: ListAsks } }, async (req) => {
    const { agentId: botId } = req.query
    if (!botId) return listOf({ req, data: await asks.waiting({ actor: req.actor, includeSnoozed: req.query.includeSnoozed === 'true' }) })
    await botService.requireVisible({ actor: req.actor, id: botId })
    return listOf({ req, data: await asks.list({ actor: req.actor, botId }) })
  })
  app.get('/:id', { config: { security: securityAccess.member() }, schema: { params: IdParams } }, async (req) => asks.view({ actor: req.actor, id: req.params.id }))
  app.patch('/:id', { config: { security: securityAccess.member() }, schema: { params: IdParams, body: SnoozeAsk } }, async req => asks.snooze({ actor: req.actor, id: req.params.id, ...req.body }))
  app.post('/:id/approvals', { config: { security: securityAccess.member() }, schema: { params: IdParams, body: ApproveAsk } }, async (req) => asks.approve({ actor: req.actor, id: req.params.id, answer: req.body?.answer }))
  app.post('/:id/undos', { config: { security: securityAccess.member() }, schema: { params: IdParams } }, async (req) => asks.undo({ actor: req.actor, id: req.params.id }))
  app.post('/:id/declines', { config: { security: securityAccess.member() }, schema: { params: IdParams, body: DeclineAsk } }, async (req) => asks.decline({ actor: req.actor, id: req.params.id, note: req.body?.note }))
})

async function createTables(database: Kysely<Database>): Promise<void> {
  await sql`create table if not exists ask (
    id text primary key, agent_id text not null references agent(id) on delete cascade, kind text not null, input text not null, title text not null, why text not null,
    origin text not null, status text not null default 'open', note text, reply text, told boolean not null default false, member_id text, wake_id text, about text, snoozed_until timestamptz,
    created_at timestamptz not null default now(), answered_at timestamptz, expires_at timestamptz, carry_on_at timestamptz)`.execute(database)
  await sql`alter table ask add column if not exists posted text`.execute(database)
  await sql`create index if not exists ask_by_agent on ask (agent_id, created_at desc)`.execute(database)
  await allowOnly({ table: 'ask', column: 'status', values: STATUSES })
}
