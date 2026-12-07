import * as z from 'zod'
import { sql, type Kysely, type Selectable } from 'kysely'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { ApproveAsk, ASK_PROMPT, DeclineAsk, ListAsks, RemindAsk, type Ask } from '@openhut/common/asks/ask.ts'
import { agentService } from '../server/agents/agent-service.ts'
import { Origin } from '../server/inbox/routines.ts'
import { allowOnly, db } from '../server/platform/db.ts'
import type { Database } from '../server/platform/db-schema.ts'
import { emit, log } from '../server/platform/events.ts'
import { redactValues } from '../server/connections/redact.ts'
import { HttpError, messageOf } from '../server/platform/http-error.ts'
import { IdParams, listOf } from '../server/platform/responses.ts'
import { newId } from '../server/platform/secrets.ts'
import { who, type Caller } from '../server/team/identity.ts'
import { APP_PLATFORM, AskDescription, defineTool, type AskKind, type Plugin, type Tool } from './plugin.ts'
import { plugins } from './plugins.ts'
import { inbox } from '../server/inbox/inbox.ts'
import { threadService } from '../server/threads/thread-service.ts'

const SWEEP_MS = 60_000
const CARRY_ON_MS = 30 * 60_000
const UNATTENDED_MS = 24 * 60 * 60_000
const MISSING = 'That ask doesn\'t exist.'
const STATUSES = ['open', 'done', 'declined', 'expired', 'undone'] as const
const answering = new Map<string, Promise<Ask>>()

type Row = Selectable<Database['ask']>
type Kind = AskKind<z.ZodObject, z.ZodObject | undefined>

export const asks = {
  async create({ agentId, kind, input, description, origin, unattended = false }: { agentId: string; kind: string; input: unknown; description: string; origin: unknown; unattended?: boolean }): Promise<string> {
    const { said, from, parsed } = checked({ kind, input, description, origin })
    const same = JSON.stringify(parsed)
    const now = Date.now()
    const person = await personFor({ agentId, origin: from })
    const open = await db.selectFrom('ask').selectAll().where('agent_id', '=', agentId).where('kind', '=', kind).where('status', '=', 'open').where('input', '=', same)
      .$if(anyone({ kind, input: same }), (query) => query.where('person_id', 'is not distinct from', person)).executeTakeFirst()
    const asked = { origin: JSON.stringify(from), person_id: person, carry_on_at: unattended ? new Date(now + CARRY_ON_MS) : null, expires_at: unattended ? new Date(now + UNATTENDED_MS) : null }
    const row = open
      ? await db.updateTable('ask').set(asked).where('id', '=', open.id).returningAll().executeTakeFirstOrThrow()
      : await db.insertInto('ask').values({ id: newId('ask'), agent_id: agentId, kind, input: same, title: await kindOf(kind).title({ agentId, input: parsed }), why: said, ...asked }).returningAll().executeTakeFirstOrThrow()
    if (!open) emit({ name: 'ask.created', target: { type: 'ask', id: row.id, agentId, kind } })
    const late = row.carry_on_at ? ' If nobody answers in 30 minutes, OpenHut tells you to carry on without it; they can still answer for 24 hours.' : ''
    const replies = kindOf(kind).replies
    const sent = replies ? `Sent "${row.title}" (${row.id}).` : `Asked for approval (${row.id}): ${row.title}. Nothing has changed yet.`
    const whose = anyone(row) && (row.person_id || !replies) ? 'their' : 'your owner\'s'
    return `${sent}${late} Tell the person in one line that it waits for ${whose} ${replies ? 'answer' : 'approval'} in OpenHut, then stop. The answer comes back to you as a message.`
  },

  async apply({ agentId, kind, input, description, origin }: { agentId: string; kind: string; input: unknown; description: string; origin: unknown }): Promise<string> {
    const { said, from, parsed } = checked({ kind, input, description, origin })
    const found = kindOf(kind)
    if (!found.auto) throw new HttpError(500, `The ask ${kind} needs approval.`)
    const actor = await agentService.ownerOf({ id: agentId })
    const before = await found.auto.before({ agentId })
    const id = newId('ask')
    const title = await found.title({ agentId, input: parsed, applied: true })
    const note = await found.run({ actor, ask: { id, agentId, input: parsed, description: said, origin: from }, answer: found.answer ? parsed : undefined })
    await db.insertInto('ask').values({ id, agent_id: agentId, kind, input: JSON.stringify({ ...parsed, before }), title, why: said, origin: JSON.stringify(from), status: 'done', answered_at: new Date(), reply: `Done: ${title}.` }).execute()
    emit({ name: 'ask.done', actor, target: { type: 'ask', id, agentId, kind }, properties: { auto: true } })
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
    return oneAtATime({ id, work: () => approving({ actor, id, answer }) })
  },

  decline({ actor, id, note }: { actor: Caller; id: string; note?: string }): Promise<Ask> {
    return oneAtATime({ id, work: () => declining({ actor, id, note }) })
  },

  async remind({ actor, id, at }: { actor: Caller; id: string; at: string | null }): Promise<Ask> {
    const row = await owned({ actor, id })
    if (!await isFor({ actor, row })) throw new HttpError(403, 'Only the person this waits for can set a reminder.')
    const next = await db.updateTable('ask').set({ remind_at: at === null ? null : new Date(at) }).where('id', '=', id).where('status', '=', 'open').returningAll().executeTakeFirst()
    if (next) emit({ name: 'ask.reminded', actor, target: { type: 'ask', id, agentId: row.agent_id, kind: row.kind } })
    return askOf(next ?? row)
  },

  async get({ actor, id }: { actor: Caller; id: string }): Promise<Ask> {
    return askOf(await owned({ actor, id }))
  },

  async list({ actor, agentId }: { actor: Caller; agentId: string }): Promise<Ask[]> {
    await sweep()
    const owner = (await agentService.find({ id: agentId })).owner === actor.email
    const cards = Object.entries(kinds()).flatMap(([name, kind]) => kind.replies ? [name] : [])
    const rows = await db.selectFrom('ask').selectAll().where('agent_id', '=', agentId)
      .where((eb) => eb.or([eb('kind', 'not in', ['', ...cards]), eb('person_id', '=', actor.id), ...owner ? [eb('person_id', 'is', null)] : []]))
      .orderBy('created_at', 'desc').orderBy('id', 'desc').limit(50).execute()
    return asksOf(rows)
  },

  async waiting({ actor }: { actor: Caller }): Promise<Ask[]> {
    await sweep()
    const rows = await db.selectFrom('ask').selectAll().where('status', '=', 'open').where('remind_at', 'is', null).orderBy('created_at', 'desc').orderBy('id', 'desc').execute()
    const may = await Promise.all(rows.map(async (row) => await isFor({ actor, row }) && canAnswer({ actor, row })))
    return asksOf(rows.filter((_, index) => may[index]))
  },

  async inChat({ agentId, since }: { agentId: string; since: Date }): Promise<string[]> {
    const rows = await db.selectFrom('ask').select(['id', 'origin']).where('agent_id', '=', agentId).where('created_at', '>=', since).orderBy('created_at').execute()
    return rows.filter(inApp).map((row) => row.id)
  },

  sweep,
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
    agent: () => ({ instructions: ASK_PROMPT }),
    tools,
    afterTurn: async ({ agentId, since }) => {
      const ids = await asks.inChat({ agentId, since })
      return ids.length ? { type: 'data-asks', data: ids } : undefined
    },
    start: () => {
      void forgetSecrets().catch((err: unknown) => log.warn({ event: 'ask.forget_failed', error: messageOf(err) }))
      setInterval(() => void sweep().catch((err: unknown) => log.warn({ event: 'ask.sweep_failed', error: messageOf(err) })), SWEEP_MS).unref()
    },
  }
}

export async function forgetSecrets(): Promise<void> {
  const names = Object.entries(kinds()).flatMap(([name, kind]) => Object.values(kind.input.shape).some(isSecret) ? [name] : [])
  await forget(await db.selectFrom('ask').selectAll().where('status', '!=', 'open').where('kind', 'in', names).execute())
  const { rows } = await sql<{ found: string | null }>`select to_regclass('change_request')::text as found`.execute(db)
  if (rows[0]?.found) await sql`update change_request set input = ask.input from ask where ask.id = change_request.id and ask.status <> 'open' and ask.input <> change_request.input`.execute(db)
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
    run: async ({ description, ...input }, { agent, origin }) => asks.apply({ agentId: agent.id, kind: name, input, description: String(description), origin }),
  })
  return defineTool({
    description: `${description} ${kind.replies ? 'They answer' : `${kind.anyone ? 'A person' : 'Your owner'} approves it`} in OpenHut first: the call returns at once, and the answer comes back to you as a message.`,
    input: { description: AskDescription, ...kind.input.shape },
    run: async ({ description, ...input }, { agent, origin }) => asks.create({ agentId: agent.id, kind: name, input, description: String(description), origin }),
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

async function approving({ actor, id, answer }: { actor: Caller; id: string; answer?: unknown }): Promise<Ask> {
  const row = await owned({ actor, id })
  if (row.status !== 'open') return askOf(row)
  const kind = kinds()[row.kind]
  if (!kind) throw new HttpError(409, 'OpenHut can\'t do this kind of ask any more.')
  const input = JSON.parse(row.input) as Record<string, unknown>
  const given = kind.answer ? kind.answer.safeParse(answer ?? pick({ from: input, keys: Object.keys(kind.answer.shape) })) : undefined
  if (given && !given.success) throw new HttpError(400, `That answer isn't valid. ${z.prettifyError(given.error)}`)
  const edits = given?.data ? pick({ from: given.data, keys: Object.keys(kind.input.shape) }) : {}
  const final = { ...input, ...edits }
  const title = await Promise.resolve().then(() => kind.title({ agentId: row.agent_id, input: final, applied: true })).catch(() => row.title)
  const note = await kind.run({ actor, ask: { ...askFor(row), input: final }, answer: given?.data })
  const set = kind.replies ? { person_id: actor.id, note: note || null, reply: `${actor.email} answered "${title}":\n\n${note || ''}` } : { reply: `Approved and done: ${title}.${note ? ` ${note}` : ''}` }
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
  return answered({ actor, row, status: 'declined', set: { ...kind?.replies && { person_id: actor.id }, note: said, reply: `${head} ${next}` } })
}

function oneAtATime({ id, work }: { id: string; work: () => Promise<Ask> }): Promise<Ask> {
  const run = (answering.get(id) ?? Promise.resolve()).catch(() => undefined).then(work)
  answering.set(id, run)
  return run.finally(() => { if (answering.get(id) === run) answering.delete(id) })
}

async function answered({ actor, row, status, set }: { actor?: Caller; row: Row; status: 'done' | 'declined'; set: Partial<Pick<Row, 'input' | 'title' | 'note' | 'reply' | 'person_id'>> }): Promise<Ask> {
  const done = await db.updateTable('ask').set({ ...set, input: JSON.stringify(withoutSecrets({ kind: row.kind, input: set.input ?? row.input })), status, answered_at: new Date() }).where('id', '=', row.id).where('status', '=', 'open').returningAll().executeTakeFirst()
  if (!done) return askOf(await db.selectFrom('ask').selectAll().where('id', '=', row.id).executeTakeFirstOrThrow())
  await tell(done)
  emit({ name: `ask.${status}`, actor, target: { type: 'ask', id: row.id, agentId: row.agent_id, kind: row.kind } })
  return askOf(done)
}

async function sweep(): Promise<void> {
  const names = Object.keys(kinds())
  const now = new Date()
  const unanswered = await db.updateTable('ask').set({ carry_on_at: null }).where('status', '=', 'open').where('carry_on_at', '<=', now).returningAll().execute()
  const due = await db.updateTable('ask').set({ remind_at: null }).where('status', '=', 'open').where('remind_at', '<=', now).returningAll().execute()
  const late = await db.updateTable('ask').set({ status: 'expired', answered_at: now }).where('status', '=', 'open').where('expires_at', '<=', now).returningAll().execute()
  const gone = await db.updateTable('ask').set((eb) => ({ status: 'expired', answered_at: now, reply: sql<string>`${eb.ref('title')} || ${' didn\'t happen: OpenHut can\'t do this kind of ask any more.'}` }))
    .where('status', '=', 'open').where('kind', 'not in', names.length ? names : ['']).returningAll().execute()
  await forget([...late, ...gone])
  for (const row of [...unanswered, ...gone]) await tell(row)
  for (const row of due) emit({ name: 'ask.due', target: { type: 'ask', id: row.id, agentId: row.agent_id, kind: row.kind } })
  for (const row of [...late, ...gone]) emit({ name: 'ask.expired', target: { type: 'ask', id: row.id, agentId: row.agent_id, kind: row.kind } })
}

async function tell(row: Row): Promise<void> {
  const origin = originOf(row)
  const open = await db.selectFrom('ask').select('title').where('agent_id', '=', row.agent_id).where('status', '=', 'open').where('origin', '=', row.origin).where('id', '!=', row.id).execute()
  const said = [{ ref: `${row.id}${row.status}`, at: new Date(row.answered_at ?? Date.now()), author: 'OpenHut', text: noteOf({ row, open }), meta: { wake: true, silent: true, ask: row.id, origin, ...row.person_id && { personId: row.person_id } } }]
  await inbox.receive({ agentId: row.agent_id, where: await inbox.whereOf({ agentId: row.agent_id, origin }), said })
    .catch((err: unknown) => log.warn({ event: 'ask.tell_failed', ask: row.id, error: messageOf(err) }))
}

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
  if (anyone(row)) await agentService.requireUse({ actor, id: row.agent_id })
  else await agentService.requireOwner({ actor, id: row.agent_id })
  if (kinds()[row.kind]?.replies && !await isFor({ actor, row })) throw new HttpError(404, MISSING)
}

async function isFor({ actor, row }: { actor: Caller; row: Row }): Promise<boolean> {
  if (row.person_id && anyone(row)) return row.person_id === actor.id
  return (await agentService.find({ id: row.agent_id })).owner === actor.email
}

async function personFor({ agentId, origin }: { agentId: string; origin: Origin }): Promise<string | null> {
  const id = await threadService.talkingTo({ agentId, origin })
  const person = id && await db.selectFrom('person').select(['id', 'email', 'role']).where('id', '=', id).where('removed_at', 'is', null).executeTakeFirst()
  return person && (await agentService.visibleIds({ actor: person })).has(agentId) ? person.id : null
}

async function canAnswer({ actor, row }: { actor: Caller; row: Row }): Promise<boolean> {
  const input = JSON.parse(row.input) as Record<string, unknown>
  const { agent } = input
  if (kinds()[row.kind]?.possible?.({ actor, input }) === false) return false
  try {
    await requireAnswer({ actor, row })
    if (typeof agent === 'string') await agentService.requireOwner({ actor, id: (await agentService.named({ from: row.agent_id, name: agent })).id })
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

function inApp(row: Pick<Row, 'origin'>): boolean {
  return originOf(row).platform === APP_PLATFORM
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

async function asksOf(rows: Row[]): Promise<Ask[]> {
  const found = await Promise.all(plugins().map((plugin) => plugin.askTasks?.(rows.map((row) => row.id))))
  const tasks = new Map(found.flatMap((each) => [...each ?? []]))
  return rows.map((row) => shown({ row, task: tasks.get(row.id) ?? null }))
}

async function askOf(row: Row): Promise<Ask> {
  return (await asksOf([row]))[0]!
}

function shown({ row, task }: { row: Row; task: Ask['task'] }): Ask {
  const answer = kinds()[row.kind]?.answer
  const form = answer && row.status === 'open' ? z.toJSONSchema(answer, { io: 'input' }) : undefined
  return {
    id: row.id, object: 'ask', kind: row.kind, agentId: row.agent_id, title: row.title, description: row.why, input: withoutSecrets(row),
    status: row.status, note: row.note, anyone: anyone(row), task, threadId: threadOf(row), remindAt: row.remind_at ? new Date(row.remind_at).toISOString() : null, ...form && { form }, createdAt: row.created_at.toISOString(), answeredAt: row.answered_at ? new Date(row.answered_at).toISOString() : null,
  }
}

const controller: FastifyPluginAsyncZod = async (app) => {
  app.get('/', { schema: { querystring: ListAsks } }, async (req) => {
    const actor = await who(req)
    const { agentId } = req.query
    if (!agentId) return listOf({ req, data: await asks.waiting({ actor }) })
    await agentService.requireVisible({ actor, id: agentId })
    return listOf({ req, data: await asks.list({ actor, agentId }) })
  })
  app.post('/:id/approvals', { schema: { params: IdParams, body: ApproveAsk } }, async (req) => asks.approve({ actor: await who(req), id: req.params.id, answer: req.body?.answer }))
  app.post('/:id/undos', { schema: { params: IdParams } }, async (req) => asks.undo({ actor: await who(req), id: req.params.id }))
  app.post('/:id/declines', { schema: { params: IdParams, body: DeclineAsk } }, async (req) => asks.decline({ actor: await who(req), id: req.params.id, note: req.body?.note }))
  app.post('/:id/reminders', { schema: { params: IdParams, body: RemindAsk } }, async (req) => asks.remind({ actor: await who(req), id: req.params.id, at: req.body.at }))
}

async function createTables(database: Kysely<Database>): Promise<void> {
  await sql`create table if not exists ask (
    id text primary key, agent_id text not null references agent(id) on delete cascade, kind text not null, input text not null, title text not null, why text not null,
    origin text not null, status text not null default 'open', note text, reply text, told boolean not null default false, created_at timestamptz not null default now(),
    answered_at timestamptz, expires_at timestamptz)`.execute(database)
  await sql`alter table ask add column if not exists wake_id text, add column if not exists carry_on_at timestamptz, add column if not exists remind_at timestamptz, add column if not exists person_id text`.execute(database)
  await sql`create index if not exists ask_by_agent on ask (agent_id, created_at desc)`.execute(database)
  await allowOnly({ table: 'ask', column: 'status', values: STATUSES })
  const { rows } = await sql<{ found: string | null }>`select to_regclass('change_request')::text as found`.execute(database)
  if (!rows[0]?.found) return
  await sql`alter table change_request add column if not exists expires_at timestamptz, add column if not exists result text`.execute(database)
  await sql`insert into ask (id, agent_id, kind, input, title, why, origin, status, note, reply, told, created_at, answered_at, expires_at)
    select id, agent_id, action, input, summary, why, origin,
      case status when 'pending' then 'open' when 'approved' then 'done' when 'denied' then 'declined' else 'expired' end, note,
      case status when 'approved' then 'Approved and done: ' || summary || '.' || coalesce(' The result: ' || result, '')
        when 'denied' then 'Not approved: ' || summary || '.' || coalesce(' They said: "' || note || '"', '')
        when 'expired' then 'Nobody answered in time: ' || summary || ' didn''t happen.' end,
      told, created_at, decided_at, expires_at
    from change_request where agent_id in (select id from agent) on conflict (id) do nothing`.execute(database)
}
