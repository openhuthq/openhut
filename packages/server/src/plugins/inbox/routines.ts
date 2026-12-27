import type { Selectable } from 'kysely'
import { publicAddress } from '../../server/platform/address.ts'
import { Cron } from 'croner'
import * as z from 'zod/mini'
import type { Deleted } from '@openhut/common/api.ts'
import { replyText } from '@openhut/common/threads/reply.ts'
import { RunStatus, ROUTINE_NAME_MAX, ROUTINE_PLAN_MAX, type Routine } from '@openhut/common/routines/routine.ts'
import { db } from '../../server/platform/db.ts'
import type { Database } from '../../server/platform/db-schema.ts'
import { emit, log } from '../../server/platform/events.ts'
import { HttpError, messageOf } from '../../server/platform/http-error.ts'
import { deleted } from '../../server/platform/responses.ts'
import { newId } from '../../server/platform/secrets.ts'
import { settings } from '../../server/platform/settings.ts'
import { botService, mayEdit, type BotFacts } from '../../server/bots/bot-service.ts'
import { threadService } from '../../server/threads/thread-service.ts'
import { inbox } from './inbox.ts'
import { APP_PLATFORM } from '../../core/plugin.ts'
import type { Caller } from '../../server/team/identity.ts'

const RUN_MS = 30 * 60_000
const MIN_GAP_MS = 15 * 60_000
const MAX_DAYS = 90
const DAY_MS = 86_400_000
const MAX_ACTIVE = 20
const MAX_ONCE = 100
const MAX_RUNS_A_DAY = 100
const MAX_FAILURES = 3
const CRON_SAMPLE = 100
const OFFSET = /(Z|[+-]\d\d:?\d\d)$/i
const CHAT_SESSION = /^(ag_|th_|openhut-)\S+$/

export const Origin = z.looseObject({
  platform: z.string().check(z.minLength(1), z.maxLength(40)),
  chat_id: z.string().check(z.minLength(1), z.maxLength(200)),
  chat_type: z.optional(z.nullable(z.string())),
  chat_name: z.optional(z.nullable(z.string())),
  thread_id: z.optional(z.nullable(z.string())),
  user_id: z.optional(z.nullable(z.string())),
  user_name: z.optional(z.nullable(z.string())),
})
export type Origin = z.infer<typeof Origin>
type Stored = Origin & { place: string }
type RoutineRow = Selectable<Database['routine']>
type ScheduleInput = { name: string; plan: string; at?: string; cron?: string; until?: string; origin?: unknown; replaces?: string }

const ranToday = new Map<string, { day: string; count: number; capLogged: boolean }>()

export const routineService = {
  inRun: (botId: string): Promise<boolean> => openRun(botId),

  ran: (row: RoutineRow): Promise<Routine> => routineOf(row),

  lastRun: (row: RoutineRow): Promise<Routine['last']> => lastRun(row),

  async schedule({ botId, input }: { botId: string; input: ScheduleInput }): Promise<string> {
    const name = input.name.trim().slice(0, ROUTINE_NAME_MAX)
    const plan = input.plan.trim().slice(0, ROUTINE_PLAN_MAX)
    if (!name || !plan) throw new HttpError(400, 'Give the routine a name and a plan.')
    if (!!input.at === !!input.cron) throw new HttpError(400, 'Send either at (one time) or cron (repeating), not both.')
    const old = input.replaces ? await db.selectFrom('routine').selectAll().where('id', '=', input.replaces).where('agent_id', '=', botId).executeTakeFirst() : undefined
    if (input.replaces && !old) throw new HttpError(404, `No routine ${input.replaces}. Call routine with no arguments to see yours.`)
    const given = old ? { success: true as const, data: withoutPlace(originOf(old)) } : z.safeParse(Origin, input.origin)
    if (!given.success) throw new HttpError(400, 'You can only set up routines from a chat you\'re in.')
    if (!old && await openRun(botId)) throw new HttpError(409, 'A routine can\'t set up another routine. Tell the person instead.')
    const id = old?.id ?? newId('rt')
    const here = !(await elsewhere(given.data)) && (!!input.at || given.data.chat_id.startsWith('th_'))
    const origin = here ? given.data : await ownThread({ botId, id, name })
    const place = await placeOf(origin)
    const once = !!input.at
    const cap = once ? MAX_ONCE : MAX_ACTIVE
    const active = await db.selectFrom('routine').select((eb) => eb.fn.countAll<number>().as('n')).where('agent_id', '=', botId).where('cron', once ? 'is' : 'is not', null).executeTakeFirstOrThrow()
    if (!old && Number(active.n) >= cap) throw new HttpError(409, `You already have ${cap} ${once ? 'one-time' : 'repeating'} routines. Cancel one with routine first.`)
    const now = new Date()
    const at = input.at ? timeOf({ value: input.at, field: 'at' }) : null
    if (at && at.getTime() < now.getTime() - 60_000) throw new HttpError(400, 'That time has passed. Pick a time in the future.')
    const endless = !!old?.cron && !old.until && !!input.cron
    const until = input.cron && !endless ? untilOf({ value: input.until, now }) : null
    const nextRunAt = at ?? nextOf({ cron: checkedCron(input.cron ?? ''), after: now })
    const fields = { name, plan, at, cron: input.cron ?? null, until, origin: JSON.stringify({ ...origin, place }), next_run_at: nextRunAt }
    const row = old
      ? await db.updateTable('routine').set({ ...fields, failures: 0 }).where('id', '=', old.id).returningAll().executeTakeFirstOrThrow()
      : await db.insertInto('routine').values({ id, agent_id: botId, ...fields, created_by: await threadService.talkingTo({ botId, origin: given.data }) ?? null }).returningAll().executeTakeFirstOrThrow()
    changed({ name: old ? 'routine.updated' : 'routine.scheduled', botId, routineId: row.id, properties: { cron: row.cron, at: at?.toISOString() } })
    return `${old ? 'Changed' : 'Scheduled'} ${row.id}, next ${nextRunAt ? shortTime(nextRunAt) : 'never'}${row.cron ? ` (its cron runs in ${settings.timeZone()})` : ''}. Each run reaches you ${here ? 'in this chat' : 'in its own thread'} in the OpenHut app. If people should see the result somewhere, the plan says where, and you post it with post_message.${endless ? ' No end date, as the owner set it.' : ''}${row.cron && !endless ? ` It stops ${shortTime(new Date(row.until ?? now))} unless the owner turns on No end date at ${publicAddress()}/bots/${encodeURIComponent(botId)}/routines/${row.id}.` : ''}`
  },

  async listForBot({ botId }: { botId: string }): Promise<string> {
    const rows = await db.selectFrom('routine').selectAll().where('agent_id', '=', botId).orderBy('created_at').execute()
    if (!rows.length) return 'No routines.'
    return [`Times are in ${settings.timeZone()}.`, ...rows.map((row) => `${row.id} ${row.name} · ${row.cron ?? 'once'} · ${row.next_run_at ? `next ${shortTime(new Date(row.next_run_at))}` : stoppedOf(row) ?? 'running now'}`)].join('\n')
  },

  async cancel({ botId, id, reason }: { botId: string; id: string; reason: string }): Promise<string> {
    const gone = await db.deleteFrom('routine').where('id', '=', id).where('agent_id', '=', botId).returningAll().executeTakeFirst()
    if (!gone) throw new HttpError(404, `No routine ${id}. Call routine with no arguments to see yours.`)
    changed({ name: 'routine.ended', botId, routineId: id, properties: { reason: reason.slice(0, 200) || 'cancelled' } })
    return 'Stopped.'
  },

  async list({ actor, botId }: { actor: Caller; botId: string }): Promise<Routine[]> {
    await editable({ actor, id: botId })
    const rows = await db.selectFrom('routine').selectAll().where('agent_id', '=', botId).orderBy('next_run_at', (ob) => ob.asc().nullsLast()).execute()
    return Promise.all(rows.map(routineOf))
  },

  async stop({ actor, id }: { actor: Caller; id: string }): Promise<Deleted<'routine'>> {
    const row = await db.selectFrom('routine').select('agent_id').where('id', '=', id).executeTakeFirst()
    const botId = row?.agent_id
    if (!botId) throw new HttpError(404, `There's no routine ${id}.`)
    await editable({ actor, id: botId })
    await db.deleteFrom('routine').where('id', '=', id).execute()
    changed({ name: 'routine.ended', botId, routineId: id, properties: { reason: 'stopped by the owner' } })
    return deleted({ id, object: 'routine' })
  },

  async retime(): Promise<void> {
    const now = new Date()
    const rows = await db.selectFrom('routine').select(['id', 'cron']).where('cron', 'is not', null).where('next_run_at', 'is not', null).execute()
    for (const row of rows) await db.updateTable('routine').set({ next_run_at: nextOf({ cron: row.cron ?? '', after: now }) }).where('id', '=', row.id).execute()
  },

  setTimeZone: async (zone: string): Promise<void> => {
    if (zone === settings.timeZone() || !validZone(zone)) return
    await settings.setTimeZone(zone)
    await routineService.retime()
  },

  tick: (now: Date): Promise<void> => tickOnce(now),

  // Hands a routine to another bot; it runs in a thread of its new bot.
  async move({ id, to }: { id: string; to: string }): Promise<void> {
    const row = await db.selectFrom('routine').select('name').where('id', '=', id).executeTakeFirstOrThrow()
    await db.updateTable('thread').set({ key: null }).where('key', '=', `routine:${id}`).where('agent_id', '!=', to).execute()
    const origin = await ownThread({ botId: to, id, name: row.name })
    await db.updateTable('routine').set({ agent_id: to, origin: JSON.stringify({ ...origin, place: await placeOf(origin) }) }).where('id', '=', id).execute()
  },

  async moveToApp({ row, line }: { row: RoutineRow; line: string }): Promise<void> {
    const origin = await ownThread({ botId: row.agent_id, id: row.id, name: row.name })
    const plan = row.plan.includes(line) ? row.plan : `${row.plan.trimEnd()}\n${line}`
    await db.updateTable('routine').set({ plan, origin: JSON.stringify({ ...origin, place: await placeOf(origin) }) }).where('id', '=', row.id).returningAll().executeTakeFirstOrThrow()
  },

  async runNow({ actor, botId, id }: { actor?: Caller; botId?: string; id: string }): Promise<void> {
    const row = await db.selectFrom('routine').selectAll().where('id', '=', id).$if(!!botId, (qb) => qb.where('agent_id', '=', botId ?? '')).executeTakeFirst()
    if (!row) throw new HttpError(404, botId ? `No routine ${id}. Call routine with no arguments to see yours.` : `There's no routine ${id}.`)
    if (actor) await editable({ actor, id: row.agent_id })
    const bot = await db.selectFrom('agent').select(['name']).where('id', '=', row.agent_id).executeTakeFirstOrThrow()
    if (running(await lastRun(row))) throw new HttpError(409, `${row.name} is running now. Wait for this run to finish.`)
    if (await fire({ row, now: new Date(), early: true })) return
    const after = await db.selectFrom('routine').select(['run_status', 'run_text']).where('id', '=', id).executeTakeFirst()
    if (after?.run_status === 'failed' && after.run_text) throw new HttpError(409, `${row.name} couldn't run: ${after.run_text}`)
    throw new HttpError(409, `${bot.name} already ran ${MAX_RUNS_A_DAY} routines today. Try again tomorrow.`)
  },

  async get({ id }: { id: string }): Promise<Routine> {
    const row = await db.selectFrom('routine').selectAll().where('id', '=', id).executeTakeFirst()
    if (!row) throw new HttpError(404, `There's no routine ${id}. A one-time routine ends once it runs.`)
    return routineOf(row)
  },

  async update({ actor, id, until }: { actor: Caller; id: string; until?: string | null }): Promise<Routine> {
    const row = await db.selectFrom('routine').selectAll().where('id', '=', id).executeTakeFirst()
    if (!row) throw new HttpError(404, `There's no routine ${id}.`)
    await editable({ actor, id: row.agent_id })
    if (until !== undefined && !row.cron) throw new HttpError(400, 'A one-time routine has no end date.')
    const next = await db.updateTable('routine').set({
      ...until !== undefined && { until: until === null ? null : untilOf({ value: until, now: new Date(), most: null }) },
    }).where('id', '=', id).returningAll().executeTakeFirstOrThrow()
    changed({ name: 'routine.updated', botId: row.agent_id, routineId: id })
    return routineOf(next)
  },

}

async function tickOnce(now: Date): Promise<void> {
  const expired = await db.deleteFrom('routine').where('until', '<=', now).returningAll().execute()
  for (const row of expired) changed({ name: 'routine.ended', botId: row.agent_id, routineId: row.id, properties: { reason: 'until passed' } })
  const due = await db.selectFrom('routine').selectAll().where('next_run_at', '<=', now).orderBy('next_run_at').execute()
  for (const row of due) await fire({ row, now }).catch((err: unknown) => log.warn({ event: 'routine.fire_failed', routine: row.id, error: messageOf(err) }))
}

async function fire({ row, now, early = false }: { row: RoutineRow; now: Date; early?: boolean }): Promise<boolean> {
  if (!await db.selectFrom('agent').select('id').where('id', '=', row.agent_id).executeTakeFirst()) return false
  if (!underCap({ botId: row.agent_id, now })) return false
  const origin = withoutPlace(originOf(row))
  const refused = await placeOf(origin).then(() => null, (err: unknown) => messageOf(err))
  if (refused) {
    const failed = await db.updateTable('routine').set((eb) => ({ run_status: 'failed', run_text: refused, run_at: now, failures: eb('failures', '+', 1), next_run_at: nextRunOf({ row, now, early }) }))
      .where('id', '=', row.id).returningAll().executeTakeFirst()
    changed({ name: 'routine.run', botId: row.agent_id, routineId: row.id, properties: { status: 'failed', reason: refused } })
    if (failed && (!failed.cron || failed.failures >= MAX_FAILURES)) await db.updateTable('routine').set({ next_run_at: null }).where('id', '=', row.id).execute()
    return false
  }
  const at = early || !row.next_run_at ? now : new Date(row.next_run_at)
  const ref = `ru_${row.id}_${at.getTime().toString(36)}`
  const text = runText({ row, last: await lastRun(row) })
  await inbox.receive({ botId: row.agent_id, where: await inbox.whereOf({ botId: row.agent_id, origin }), title: row.name, said: [{ ref, at, author: row.name, text, meta: { wake: true, routine: row.id, occurrence: ref, origin } }] })
  changed({ name: 'routine.run', botId: row.agent_id, routineId: row.id, properties: { run: ref, status: 'open' } })
  if (!row.cron) {
    await db.deleteFrom('routine').where('id', '=', row.id).execute()
    changed({ name: 'routine.ended', botId: row.agent_id, routineId: row.id, properties: { reason: 'ran once' } })
    return true
  }
  await db.updateTable('routine').set({ run_status: null, run_text: null, run_at: now, failures: 0, next_run_at: nextRunOf({ row, now, early }) }).where('id', '=', row.id).execute()
  return true
}

function nextRunOf({ row, now, early }: { row: RoutineRow; now: Date; early: boolean }): Date | null {
  if (early) return row.next_run_at
  return row.cron ? nextOf({ cron: row.cron, after: now }) : null
}

async function lastRun(row: RoutineRow): Promise<Routine['last']> {
  if (row.run_status === 'failed' && row.run_at) return { status: 'failed', at: new Date(row.run_at).toISOString(), text: row.run_text }
  const where = await inbox.whereOf({ botId: row.agent_id, origin: withoutPlace(originOf(row)) }).catch(() => undefined)
  const threadId = typeof where === 'string' ? where : where && await threadService.placed(where)
  if (!threadId) return null
  const said = await threadService.messages(threadId).catch(() => [])
  const asked = said.findLastIndex((each) => each.message.role === 'user' && (each.message.metadata as { routine?: unknown } | undefined)?.routine === row.id)
  if (asked < 0) return null
  const at = new Date(timeOfId(said[asked].id)).toISOString()
  const receipt = z.object({ occurrence: z.string(), outcome: z.optional(z.object({ status: RunStatus, text: z.nullable(z.string()) })) }).safeParse(said[asked].message.metadata)
  if (receipt.success) return { at, ...(receipt.data.outcome ?? { status: 'open' as const, text: null }) }
  // Older requests predate explicit occurrence receipts.
  const reply = said.find((each) => {
    const metadata = (each.message.metadata ?? {}) as { agentId?: unknown; answered?: unknown }
    return each.message.role === 'assistant' && (metadata.agentId ?? row.agent_id) === row.agent_id && String(metadata.answered ?? each.id) >= said[asked].id
  })
  if (!reply) return { status: 'open', at, text: null }
  const silent = !!(reply.message.metadata as { silent?: unknown } | undefined)?.silent
  return { status: silent ? 'quiet' : 'told', at, text: silent ? null : replyText(reply.message.parts).slice(0, 2000) }
}

const running = (last: Routine['last']): boolean => last?.status === 'open' && Date.now() - new Date(last.at).getTime() < RUN_MS

export const timeOfId = (id: string): number => parseInt(id.slice(4, 13), 36) || 0

function underCap({ botId, now }: { botId: string; now: Date }): boolean {
  const day = now.toISOString().slice(0, 10)
  const today = ranToday.get(botId)
  const count = today?.day === day ? today : { day, count: 0, capLogged: false }
  if (count.count >= MAX_RUNS_A_DAY) {
    if (!count.capLogged) log.warn({ event: 'routine.run', agent: botId, status: 'capped', limit: MAX_RUNS_A_DAY })
    ranToday.set(botId, { ...count, capLogged: true })
    return false
  }
  ranToday.set(botId, { ...count, count: count.count + 1 })
  return true
}

async function openRun(botId: string): Promise<boolean> {
  const rows = await db.selectFrom('routine').selectAll().where('agent_id', '=', botId).execute()
  return (await Promise.all(rows.map(lastRun))).some(running)
}

async function placeOf(origin: Origin): Promise<string> {
  if (origin.platform !== APP_PLATFORM || !CHAT_SESSION.test(origin.chat_id)) throw new HttpError(400, 'You can only set up routines from a chat you\'re in.')
  return 'the OpenHut app'
}

export async function elsewhere(origin: Origin): Promise<string | undefined> {
  if (origin.platform !== APP_PLATFORM) return (origin.place as string | undefined) || origin.chat_name || 'the chat it was set up in'
  const row = await db.selectFrom('thread').select(['channel', 'place']).where('id', '=', origin.chat_id.split('.')[0] ?? '').executeTakeFirst()
  if (!row || row.channel === 'web') return undefined
  return (row.place ? (JSON.parse(row.place) as { chat_name?: string }).chat_name : undefined) || 'the chat it was set up in'
}

async function ownThread({ botId, id, name }: { botId: string; id: string; name: string }): Promise<Origin> {
  const threadId = await threadService.open({ botId, key: `routine:${id}`, title: name, origin: { platform: 'routine', label: name } })
  return { platform: APP_PLATFORM, chat_id: threadId }
}

async function routineOf(row: RoutineRow): Promise<Routine> {
  const last = await lastRun(row).catch(() => null)
  const origin = originOf(row)
  const threadId = origin.platform === APP_PLATFORM && origin.chat_id.startsWith('th_') ? origin.chat_id.split('.')[0] : undefined
  return {
    id: row.id, object: 'routine', agentId: row.agent_id, threadId, name: row.name, plan: row.plan,
    at: iso(row.at), cron: row.cron, until: iso(row.until),
    nextRunAt: iso(row.next_run_at), stopped: stoppedOf(row),
    last,
    createdAt: new Date(row.created_at).toISOString(),
  }
}

function stoppedOf(row: RoutineRow): string | null {
  if (row.next_run_at || row.run_status !== 'failed') return null
  return row.cron ? 'Stopped after 3 failed tries' : 'Couldn\'t run'
}

function runText({ row, last: before }: { row: RoutineRow; last: Routine['last'] }): string {
  const end = row.cron ? ' When this is done for good, say so in one line, then cancel it with routine, its id and cancel.' : ' This runs once and ends by itself.'
  const last = before?.status === 'told' && before.text ? `\nYour last post: """${before.text}"""` : ''
  return `Routine ${row.id}: time for "${row.name}". Your plan: ${row.plan}${last}\n`
    + 'Your reply stays here in the OpenHut app. If the plan says to post somewhere, post there with post_message. '
    + 'Post only if something changed since your last post and a person needs to know or act. '
    + `Nothing found, no change, a blocker you already reported, or a problem with an outside cause: reply exactly [SILENT].${end}`
}

function originOf(row: RoutineRow): Stored {
  const parsed = JSON.parse(row.origin) as Stored
  return { ...parsed, place: parsed.place ?? '' }
}

function withoutPlace(origin: Stored): Origin {
  const { place: _place, ...rest } = origin
  return rest
}

function checkedCron(cron: string): string {
  let runs: Date[]
  try {
    runs = new Cron(cron, { timezone: settings.timeZone(), paused: true }).nextRuns(CRON_SAMPLE)
  } catch {
    throw new HttpError(400, `${cron} isn't a cron expression. Use minute hour day month weekday, like 0 9 * * 1-5.`)
  }
  if (runs.length < 2) throw new HttpError(400, 'That cron never repeats. Use at for a one-time routine.')
  const gap = Math.min(...runs.slice(1).map((run, index) => run.getTime() - runs[index].getTime()))
  if (gap < MIN_GAP_MS) throw new HttpError(400, 'Repeat at most every 15 minutes.')
  return cron
}

function nextOf({ cron, after }: { cron: string; after: Date }): Date | null {
  return new Cron(cron, { timezone: settings.timeZone(), paused: true }).nextRun(after)
}

function untilOf({ value, now, most = new Date(now.getTime() + MAX_DAYS * DAY_MS) }: { value: string | undefined; now: Date; most?: Date | null }): Date {
  if (!value && most) return most
  const until = timeOf({ value: value ?? '', field: 'until' })
  if (until <= now) throw new HttpError(400, 'until has passed. Pick a date in the future.')
  return most && until > most ? most : until
}

function timeOf({ value, field }: { value: string; field: string }): Date {
  const time = new Date(value)
  if (!OFFSET.test(value) || Number.isNaN(time.getTime())) throw new HttpError(400, `${field} needs an ISO time with an offset, like 2026-11-28T09:00:00+01:00.`)
  return time
}

function validZone(zone: string): boolean {
  try {
    Intl.DateTimeFormat('en', { timeZone: zone })
    return true
  } catch {
    return false
  }
}

function shortTime(date: Date): string {
  return date.toLocaleString('en-US', { timeZone: settings.timeZone(), weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZoneName: 'short' })
}

const iso = (value: Date | string | null): string | null => value ? new Date(value).toISOString() : null

function changed({ name, botId, routineId, properties }: { name: string; botId: string; routineId: string; properties?: Record<string, unknown> }): void {
  emit({ name, target: { type: 'routine', id: routineId, agentId: botId }, properties })
}

async function editable({ actor, id }: { actor: Caller; id: string }): Promise<BotFacts> {
  const facts = await botService.find({ id })
  if (!mayEdit({ facts, actor })) throw new HttpError(403, `Only ${facts.owner} or an admin can see and stop ${facts.value.name}'s routines.`)
  return facts
}
