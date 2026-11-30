import type { Selectable } from 'kysely'
import { Cron } from 'croner'
import * as z from 'zod/mini'
import type { Deleted } from '@openhut/common/api.ts'
import { replyText } from '@openhut/common/threads/reply.ts'
import { ROUTINE_NAME_MAX, ROUTINE_PLAN_MAX, RoutineRecord, type Routine } from '@openhut/common/routines/routine.ts'
import { db } from '../platform/db.ts'
import type { Database } from '../platform/db-schema.ts'
import { emit, log } from '../platform/events.ts'
import { HttpError, messageOf } from '../platform/http-error.ts'
import { deleted } from '../platform/responses.ts'
import { newId, sha } from '../platform/secrets.ts'
import { settings } from '../platform/settings.ts'
import { agentService, mayEdit, placeOf as recordPlace, type AgentFacts } from '../agents/agent-service.ts'
import { recordsService, type Held } from '../platform/records.ts'
import { HOME } from '../team/home.ts'
import { threadService } from '../threads/thread-service.ts'
import { inbox } from './inbox.ts'
import { APP_PLATFORM } from '../../core/plugin.ts'
import type { Caller } from '../team/identity.ts'

const TICK_MS = 60_000
const RUN_MS = 30 * 60_000
const MIN_GAP_MS = 15 * 60_000
const MAX_DAYS = 90
const DAY_MS = 86_400_000
const MAX_ACTIVE = 20
const MAX_RUNS_A_DAY = 100
const MAX_FAILURES = 3
const CRON_SAMPLE = 100
const OFFSET = /(Z|[+-]\d\d:?\d\d)$/i
const CHAT_SESSION = /^(ag_|th_|openhut-)\S+$/
const PLATFORM_NAMES: Record<string, string> = { slack: 'Slack', whatsapp: 'WhatsApp', telegram: 'Telegram', discord: 'Discord' }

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
export const placeFor = (input: { agentId: string; origin: Origin }): Promise<string> => placeOf(input)
type Stored = Origin & { place: string }
type RoutineRow = Selectable<Database['inbox_source']>
type ScheduleInput = { name: string; plan: string; at?: string; cron?: string; until?: string; origin?: unknown; replaces?: string }

const ranToday = new Map<string, { day: string; count: number; capLogged: boolean }>()

export const routineService = {
  inRun: (agentId: string): Promise<boolean> => openRun(agentId),

  ran: (row: RoutineRow): Promise<Routine> => routineOf(row),

  lastRun: (row: RoutineRow): Promise<Routine['last']> => lastRun(row),

  async schedule({ agentId, input }: { agentId: string; input: ScheduleInput }): Promise<string> {
    const name = input.name.trim().slice(0, ROUTINE_NAME_MAX)
    const plan = input.plan.trim().slice(0, ROUTINE_PLAN_MAX)
    if (!name || !plan) throw new HttpError(400, 'Give the routine a name and a plan.')
    if (!!input.at === !!input.cron) throw new HttpError(400, 'Send either at (one time) or cron (repeating), not both.')
    const old = input.replaces ? await db.selectFrom('inbox_source').selectAll().where('id', '=', input.replaces).where('agent_id', '=', agentId).where('kind', '=', 'schedule').executeTakeFirst() : undefined
    if (input.replaces && !old) throw new HttpError(404, `No routine ${input.replaces}. Call list_routines to see yours.`)
    const origin = old ? { success: true as const, data: hermesOrigin(originOf(old)) } : z.safeParse(Origin, input.origin)
    if (!origin.success) throw new HttpError(400, 'You can only set up routines from a chat you\'re in.')
    const place = await placeOf({ agentId, origin: origin.data })
    if (!old && await openRun(agentId)) throw new HttpError(409, 'A routine can\'t set up another routine. Tell the person instead.')
    const active = await db.selectFrom('inbox_source').select((eb) => eb.fn.countAll<number>().as('n')).where('agent_id', '=', agentId).where('kind', '=', 'schedule').executeTakeFirstOrThrow()
    if (!old && Number(active.n) >= MAX_ACTIVE) throw new HttpError(409, `You already have ${MAX_ACTIVE} routines. Stop one with cancel_routine first.`)
    const now = new Date()
    const at = input.at ? timeOf({ value: input.at, field: 'at' }) : null
    if (at && at.getTime() < now.getTime() - 60_000) throw new HttpError(400, 'That time has passed. Pick a time in the future.')
    const endless = !!old?.cron && !old.until && !!input.cron
    const until = input.cron && !endless ? untilOf({ value: input.until, now }) : null
    const nextRunAt = at ?? nextOf({ cron: checkedCron(input.cron ?? ''), after: now })
    const fields = { name, plan, at, cron: input.cron ?? null, until, origin: JSON.stringify({ ...origin.data, place }), next_run_at: nextRunAt }
    const row = old
      ? await db.updateTable('inbox_source').set({ ...fields, failures: 0 }).where('id', '=', old.id).returningAll().executeTakeFirstOrThrow()
      : await db.insertInto('inbox_source').values({ id: newId('rt'), agent_id: agentId, kind: 'schedule', ...fields }).returningAll().executeTakeFirstOrThrow()
    await upload(row)
    changed({ name: old ? 'routine.updated' : 'routine.scheduled', agentId, routineId: row.id, properties: { cron: row.cron, at: at?.toISOString() } })
    return `${old ? 'Changed' : 'Scheduled'} ${row.id}, next ${nextRunAt ? shortTime(nextRunAt) : 'never'}${row.cron ? ` (its cron runs in ${settings.timeZone()})` : ''}. Reports go to ${place}.${endless ? ' No end date, as the owner set it.' : ''}`
  },

  async listForAgent({ agentId }: { agentId: string }): Promise<string> {
    const rows = await db.selectFrom('inbox_source').selectAll().where('agent_id', '=', agentId).where('kind', '=', 'schedule').orderBy('created_at').execute()
    if (!rows.length) return 'No routines.'
    return [`Times are in ${settings.timeZone()}.`, ...rows.map((row) => `${row.id} ${row.name} · ${row.cron ?? 'once'} · ${row.next_run_at ? `next ${shortTime(new Date(row.next_run_at))}` : stoppedOf(row) ?? 'running now'}`)].join('\n')
  },

  async cancel({ agentId, id, reason }: { agentId: string; id: string; reason: string }): Promise<string> {
    const gone = await db.deleteFrom('inbox_source').where('id', '=', id).where('agent_id', '=', agentId).where('kind', '=', 'schedule').returningAll().executeTakeFirst()
    if (!gone) throw new HttpError(404, `No routine ${id}. Call list_routines to see yours.`)
    await forget(gone)
    changed({ name: 'routine.ended', agentId, routineId: id, properties: { reason: reason.slice(0, 200) || 'cancelled' } })
    return 'Stopped.'
  },

  async list({ actor, agentId }: { actor: Caller; agentId: string }): Promise<Routine[]> {
    const facts = await editable({ actor, id: agentId })
    if (facts.row) {
      const rows = await db.selectFrom('inbox_source').selectAll().where('agent_id', '=', agentId).where('kind', '=', 'schedule').orderBy('next_run_at', (ob) => ob.asc().nullsLast()).execute()
      return Promise.all(rows.map(routineOf))
    }
    const held = await recordsService.list({ collection: 'routine', workspace: facts.workspace, parent: agentId })
    return Promise.all(held.flatMap((each) => {
      const value = RoutineRecord.safeParse(each.value).data
      return value ? [routineOf({ ...value, at: dateOf(value.at), until: dateOf(value.until), id: each.id, agent_id: agentId, kind: 'schedule', secret: null, last_at: null, next_run_at: null, run_id: null, run_status: null, run_picked_at: null, run_at: null, run_text: null, failures: 0, threads: 'each', filter: null, fingerprint: null, thread: null, card: null, skipped: 0, created_at: new Date(value.createdAt) })] : []
    }))
  },

  async stop({ actor, id }: { actor: Caller; id: string }): Promise<Deleted<'routine'>> {
    const row = await db.selectFrom('inbox_source').select('agent_id').where('id', '=', id).where('kind', '=', 'schedule').executeTakeFirst()
    const agentId = row?.agent_id ?? await parentOf(id)
    if (!agentId) throw new HttpError(404, `There's no routine ${id}.`)
    const facts = await editable({ actor, id: agentId })
    await recordsService.remove({ collection: 'routine', workspace: facts.workspace, id })
    await db.deleteFrom('inbox_source').where('id', '=', id).execute()
    changed({ name: 'routine.ended', agentId, routineId: id, properties: { reason: 'stopped by the owner' } })
    return deleted({ id, object: 'routine' })
  },

  async applyRecords({ agentId, records }: { agentId: string; records: Held[] }): Promise<void> {
    const now = new Date()
    const wanted = new Set<string>()
    for (const each of records) {
      const value = RoutineRecord.safeParse(each.value).data
      if (!value) continue
      wanted.add(each.id)
      const fields = { name: value.name, plan: value.plan, at: value.at, cron: value.cron, until: value.until, origin: value.origin }
      const nextRunAt = value.cron ? nextOf({ cron: value.cron, after: now }) : value.at && new Date(value.at) > now ? new Date(value.at) : now
      await db.insertInto('inbox_source').values({ id: each.id, agent_id: agentId, kind: 'schedule', ...fields, next_run_at: nextRunAt, created_at: new Date(value.createdAt) })
        .onConflict((oc) => oc.column('id').doUpdateSet(fields)).execute()
    }
    for (const row of await db.selectFrom('inbox_source').select('id').where('agent_id', '=', agentId).where('kind', '=', 'schedule').execute()) {
      if (!wanted.has(row.id) && await recordsService.held(row.id) > 0) await db.deleteFrom('inbox_source').where('id', '=', row.id).execute()
    }
  },

  async retime(): Promise<void> {
    const now = new Date()
    const rows = await db.selectFrom('inbox_source').select(['id', 'cron']).where('cron', 'is not', null).where('next_run_at', 'is not', null).execute()
    for (const row of rows) await db.updateTable('inbox_source').set({ next_run_at: nextOf({ cron: row.cron ?? '', after: now }) }).where('id', '=', row.id).execute()
  },

  setTimeZone: async (zone: string): Promise<void> => {
    if (zone === settings.timeZone() || !validZone(zone)) return
    await settings.setTimeZone(zone)
    await routineService.retime()
  },

  tick: (now: Date): Promise<void> => tickOnce(now),

  async runNow({ actor, agentId, id }: { actor?: Caller; agentId?: string; id: string }): Promise<void> {
    const row = await db.selectFrom('inbox_source').selectAll().where('id', '=', id).where('kind', '=', 'schedule').$if(!!agentId, (qb) => qb.where('agent_id', '=', agentId ?? '')).executeTakeFirst()
    if (!row) throw new HttpError(404, agentId ? `No routine ${id}. Call list_routines to see yours.` : `There's no routine ${id}.`)
    if (actor) await editable({ actor, id: row.agent_id })
    const agent = await db.selectFrom('agent').select(['name', 'wanted']).where('id', '=', row.agent_id).executeTakeFirstOrThrow()
    if (agent.wanted !== 'running') throw new HttpError(409, `${agent.name} is stopped. Start it, then run the routine.`)
    if (running(await lastRun(row))) throw new HttpError(409, `${row.name} is running now. Wait for this run to finish.`)
    if (await fire({ row, now: new Date(), early: true })) return
    const after = await db.selectFrom('inbox_source').select(['run_status', 'run_text']).where('id', '=', id).executeTakeFirst()
    if (after?.run_status === 'failed' && after.run_text) throw new HttpError(409, `${row.name} couldn't run: ${after.run_text}`)
    throw new HttpError(409, `${agent.name} already ran ${MAX_RUNS_A_DAY} routines today. Try again tomorrow.`)
  },

  async get({ id }: { id: string }): Promise<Routine> {
    const row = await db.selectFrom('inbox_source').selectAll().where('id', '=', id).where('kind', '=', 'schedule').executeTakeFirst()
    if (!row) throw new HttpError(404, `There's no routine ${id}. A one-time routine ends once it runs.`)
    return routineOf(row)
  },

  async update({ actor, id, origin, until }: { actor: Caller; id: string; origin?: Origin; until?: string | null }): Promise<Routine> {
    const row = await db.selectFrom('inbox_source').selectAll().where('id', '=', id).where('kind', '=', 'schedule').executeTakeFirst()
    if (!row) throw new HttpError(404, `There's no routine ${id}.`)
    await editable({ actor, id: row.agent_id })
    if (until !== undefined && !row.cron) throw new HttpError(400, 'A one-time routine has no end date.')
    const place = origin ? await placeOf({ agentId: row.agent_id, origin }) : originOf(row).place
    const next = await db.updateTable('inbox_source').set({
      ...origin && { origin: JSON.stringify({ ...origin, place }) },
      ...until !== undefined && { until: until === null ? null : untilOf({ value: until, now: new Date(), most: null }) },
    }).where('id', '=', id).returningAll().executeTakeFirstOrThrow()
    await upload(next)
    changed({ name: 'routine.updated', agentId: row.agent_id, routineId: id })
    return routineOf(next)
  },

}

async function tickOnce(now: Date): Promise<void> {
  const expired = await db.deleteFrom('inbox_source').where('kind', '=', 'schedule').where('until', '<=', now).returningAll().execute()
  for (const row of expired) await forget(row)
  for (const row of expired) changed({ name: 'routine.ended', agentId: row.agent_id, routineId: row.id, properties: { reason: 'until passed' } })
  const due = await db.selectFrom('inbox_source').selectAll().where('kind', '=', 'schedule').where('next_run_at', '<=', now).orderBy('next_run_at').execute()
  for (const row of due) await fire({ row, now }).catch((err: unknown) => log.warn({ event: 'routine.fire_failed', routine: row.id, error: messageOf(err) }))
}

async function fire({ row, now, early = false }: { row: RoutineRow; now: Date; early?: boolean }): Promise<boolean> {
  const agent = await db.selectFrom('agent').select(['id', 'wanted']).where('id', '=', row.agent_id).executeTakeFirst()
  if (agent?.wanted !== 'running') return false
  if (!underCap({ agentId: row.agent_id, now })) return false
  const origin = hermesOrigin(originOf(row))
  const refused = await placeOf({ agentId: row.agent_id, origin }).then(() => null, (err: unknown) => messageOf(err))
  if (refused) {
    const failed = await db.updateTable('inbox_source').set((eb) => ({ run_status: 'failed', run_text: refused, run_at: now, failures: eb('failures', '+', 1), next_run_at: nextRunOf({ row, now, early }) }))
      .where('id', '=', row.id).returningAll().executeTakeFirst()
    changed({ name: 'routine.run', agentId: row.agent_id, routineId: row.id, properties: { status: 'failed', reason: refused } })
    if (failed && (!failed.cron || failed.failures >= MAX_FAILURES)) await db.updateTable('inbox_source').set({ next_run_at: null }).where('id', '=', row.id).execute()
    return false
  }
  const at = early || !row.next_run_at ? now : new Date(row.next_run_at)
  const ref = `ru_${row.id}_${at.getTime().toString(36)}`
  const text = runText({ row, last: await lastRun(row) })
  await inbox.receive({ agentId: row.agent_id, where: await inbox.whereOf({ agentId: row.agent_id, origin }), title: row.name, said: [{ ref, at, author: row.name, text, meta: { wake: true, routine: row.id, origin } }] })
  changed({ name: 'routine.run', agentId: row.agent_id, routineId: row.id, properties: { run: ref, status: 'open' } })
  if (!row.cron) {
    await db.deleteFrom('inbox_source').where('id', '=', row.id).execute()
    await forget(row)
    changed({ name: 'routine.ended', agentId: row.agent_id, routineId: row.id, properties: { reason: 'ran once' } })
    return true
  }
  await db.updateTable('inbox_source').set({ run_status: null, run_text: null, run_at: now, failures: 0, next_run_at: nextRunOf({ row, now, early }) }).where('id', '=', row.id).execute()
  return true
}

function nextRunOf({ row, now, early }: { row: RoutineRow; now: Date; early: boolean }): Date | null {
  if (early) return row.next_run_at
  return row.cron ? nextOf({ cron: row.cron, after: now }) : null
}

async function lastRun(row: RoutineRow): Promise<Routine['last']> {
  if (row.run_status === 'failed' && row.run_at) return { status: 'failed', at: new Date(row.run_at).toISOString(), text: row.run_text }
  const where = await inbox.whereOf({ agentId: row.agent_id, origin: hermesOrigin(originOf(row)) }).catch(() => undefined)
  const threadId = typeof where === 'string' ? where : where && await threadService.placed(where)
  if (!threadId) return null
  const said = await threadService.messages(threadId).catch(() => [])
  const asked = said.findLastIndex((each) => each.message.role === 'user' && (each.message.metadata as { routine?: unknown } | undefined)?.routine === row.id)
  if (asked < 0) return null
  const at = new Date(timeOfId(said[asked].id)).toISOString()
  const reply = said.find((each) => {
    const metadata = (each.message.metadata ?? {}) as { agentId?: unknown; answered?: unknown }
    return each.message.role === 'assistant' && (metadata.agentId ?? row.agent_id) === row.agent_id && String(metadata.answered ?? each.id) >= said[asked].id
  })
  if (!reply) return { status: 'open', at, text: null }
  const silent = !!(reply.message.metadata as { silent?: unknown } | undefined)?.silent
  return { status: silent ? 'quiet' : 'told', at, text: silent ? null : replyText(reply.message.parts).slice(0, 2000) }
}

const running = (last: Routine['last']): boolean => last?.status === 'open' && Date.now() - new Date(last.at).getTime() < RUN_MS

const timeOfId = (id: string): number => parseInt(id.slice(4, 13), 36) || 0

function underCap({ agentId, now }: { agentId: string; now: Date }): boolean {
  const day = now.toISOString().slice(0, 10)
  const today = ranToday.get(agentId)
  const count = today?.day === day ? today : { day, count: 0, capLogged: false }
  if (count.count >= MAX_RUNS_A_DAY) {
    if (!count.capLogged) log.warn({ event: 'routine.run', agent: agentId, status: 'capped', limit: MAX_RUNS_A_DAY })
    ranToday.set(agentId, { ...count, capLogged: true })
    return false
  }
  ranToday.set(agentId, { ...count, count: count.count + 1 })
  return true
}

async function openRun(agentId: string): Promise<boolean> {
  const rows = await db.selectFrom('inbox_source').selectAll().where('agent_id', '=', agentId).where('kind', '=', 'schedule').execute()
  return (await Promise.all(rows.map(lastRun))).some(running)
}

async function placeOf({ agentId, origin }: { agentId: string; origin: Origin }): Promise<string> {
  if (origin.platform === APP_PLATFORM) {
    if (!CHAT_SESSION.test(origin.chat_id)) throw new HttpError(400, 'You can only set up routines from a chat you\'re in.')
    return 'the OpenHut app'
  }
  const channel = await db.selectFrom('channel').selectAll().where('agent_id', '=', agentId).where('kind', '=', origin.platform as 'slack').where('status', '=', 'connected').executeTakeFirst()
  if (!channel) throw new HttpError(400, `Can't post in ${PLATFORM_NAMES[origin.platform] ?? origin.platform} any more.`)
  const allowed = channel.allowed.split(',').filter(Boolean)
  if (channel.kind === 'slack') {
    const dm = origin.chat_type === 'dm' && origin.chat_id.startsWith('D')
    if (!dm && !allowed.includes(origin.chat_id)) throw new HttpError(400, `Can't post in ${origin.chat_name ? `#${origin.chat_name.replace(/^#/, '')}` : 'that channel'} any more.`)
    return dm ? 'your Slack DM' : `#${(origin.chat_name ?? origin.chat_id).replace(/^#/, '')}`
  }
  if (channel.kind === 'discord') {
    if (origin.chat_type === 'dm' || !allowed.length) throw new HttpError(400, `Can't post in ${origin.chat_name || 'that Discord chat'} any more.`)
    return origin.chat_name || 'a Discord channel'
  }
  const owner = digits(channel.owner_address)
  const chat = digits(origin.chat_id)
  const ok = chat === owner || (!channel.open && allowed.some((address) => digits(address) === chat))
  if (!ok) throw new HttpError(400, `Can't post in that ${PLATFORM_NAMES[channel.kind]} chat any more.`)
  return chat === owner ? `your ${PLATFORM_NAMES[channel.kind]}` : origin.chat_name || `a ${PLATFORM_NAMES[channel.kind]} chat`
}

export function targetOf(origin: Origin): string {
  if (origin.platform === APP_PLATFORM) return 'app'
  return sha(`${origin.platform}:${origin.chat_id}:${origin.thread_id ?? ''}`).slice(0, 12)
}

async function routineOf(row: RoutineRow): Promise<Routine> {
  const origin = originOf(row)
  const last = await lastRun(row).catch(() => null)
  return {
    id: row.id, object: 'routine', agentId: row.agent_id, name: row.name, plan: row.plan,
    at: iso(row.at), cron: row.cron, until: iso(row.until), platform: origin.platform, target: targetOf(origin), place: origin.place,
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
  const end = row.cron ? ' When this is done for good, say so in one line, then call cancel_routine.' : ' This runs once and ends by itself.'
  const last = before?.status === 'told' && before.text ? `\nYour last post: """${before.text}"""` : ''
  return `Routine ${row.id}: time for "${row.name}". Your plan: ${row.plan}${last}\n`
    + 'Post only if something changed since your last post and a person needs to know or act. '
    + `Nothing found, no change, a blocker you already reported, or a problem with an outside cause: reply exactly [SILENT].${end}`
}

function originOf(row: RoutineRow): Stored {
  const parsed = JSON.parse(row.origin) as Stored
  return { ...parsed, place: parsed.place ?? '' }
}

function hermesOrigin(origin: Stored): Origin {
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

const digits = (value: string): string => value.replace(/@.*$/, '').replace(/\D/g, '')
const iso = (value: Date | string | null): string | null => value ? new Date(value).toISOString() : null
const dateOf = (value: string | null): Date | null => value ? new Date(value) : null

function changed({ name, agentId, routineId, properties }: { name: string; agentId: string; routineId: string; properties?: Record<string, unknown> }): void {
  emit({ name, target: { type: 'routine', id: routineId, agentId }, properties })
}

async function editable({ actor, id }: { actor: Caller; id: string }): Promise<AgentFacts> {
  const facts = await agentService.find({ id })
  if (!mayEdit({ facts, actor })) throw new HttpError(403, `Only ${facts.owner} or an admin can see and stop ${facts.value.name}'s routines.`)
  return facts
}

async function parentOf(id: string): Promise<string | undefined> {
  const held = await recordsService.get({ collection: 'routine', workspace: HOME, id })
  return held && !held.deleted ? held.parent : undefined
}

async function upload(row: RoutineRow): Promise<void> {
  const value: RoutineRecord = { name: row.name, plan: row.plan, at: iso(row.at), cron: row.cron, until: iso(row.until), origin: row.origin, createdAt: new Date(row.created_at).toISOString() }
  await backUp({ row, step: (agent) => recordsService.put({ collection: 'routine', id: row.id, parent: row.agent_id, ...recordPlace(agent), value, queue: true }) })
}

async function forget(row: Pick<RoutineRow, 'id' | 'agent_id'>): Promise<void> {
  await backUp({ row, step: (agent) => recordsService.remove({ collection: 'routine', workspace: recordPlace(agent).workspace, id: row.id, queue: true }) })
}

async function backUp({ row, step }: { row: Pick<RoutineRow, 'id' | 'agent_id'>; step: (agent: Parameters<typeof recordPlace>[0]) => Promise<unknown> }): Promise<void> {
  try {
    const agent = await db.selectFrom('agent').select(['workspace', 'shared']).where('id', '=', row.agent_id).executeTakeFirst()
    if (agent) await step(agent)
  } catch (err) {
    log.warn({ event: 'routine.backup_failed', routine: row.id, error: messageOf(err) })
  }
}
