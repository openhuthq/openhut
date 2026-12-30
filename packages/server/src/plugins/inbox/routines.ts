import { expressionBuilder, type Selectable } from 'kysely'
import { publicAddress } from '../../server/platform/address.ts'
import { Cron } from 'croner'
import * as z from 'zod/mini'
import type { Deleted } from '@openhut/common/api.ts'
import { ROUTINE_NAME_MAX, ROUTINE_PLAN_MAX, type Routine } from '@openhut/common/routines/routine.ts'
import { db } from '../../server/platform/db.ts'
import type { Database } from '../../server/platform/db-schema.ts'
import { emit, log } from '../../server/platform/events.ts'
import { HttpError, messageOf } from '../../server/platform/http-error.ts'
import { deleted } from '../../server/platform/responses.ts'
import { newId } from '../../server/platform/secrets.ts'
import { settings } from '../../server/platform/settings.ts'
import { botService, mayEdit, type BotFacts } from '../../server/bots/bot-service.ts'
import { threadService } from '../../server/threads/thread-service.ts'
import { mainTurns } from '../../server/threads/main-work.ts'
import { main } from './main.ts'
import { APP_PLATFORM } from '../../core/plugin.ts'
import type { Caller } from '../../server/team/identity.ts'

const RUN_MS = 30 * 60_000
const MIN_GAP_MS = 15 * 60_000
const MAX_DAYS = 90
const DAY_MS = 86_400_000
const MAX_ACTIVE = 20
const MAX_ONCE = 100
const MAX_RUNS_A_DAY = 100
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
type RoutineRow = Selectable<Database['routine']>
type ScheduleInput = { name: string; plan: string; at?: string; cron?: string; until?: string; origin?: unknown; replaces?: string }

const ranToday = new Map<string, { day: string; count: number; capLogged: boolean }>()

export const routineService = {
  async inRun(botId: string, origin: unknown): Promise<boolean> {
    const turn = await threadService.turnOf({ botId, origin })
    if (turn) return !!mainTurns.routineOf(turn.workId)
    // A coder calls the app bridge from its own session after Main's turn ends.
    const from = z.safeParse(Origin, origin)
    if (!from.success || from.data.platform !== APP_PLATFORM || !from.data.chat_id.startsWith('th_')) return false
    const task = await db.selectFrom('delegation as d').innerJoin('thread as t', 't.id', 'd.parent_id')
      .select('t.key').where('d.thread_id', '=', from.data.chat_id).where('d.lead_id', '=', botId)
      .where('t.agent_id', '=', botId).where('d.coder', 'is not', null).executeTakeFirst()
    return !!mainTurns.routineOf(mainTurns.workOf(task?.key))
  },

  async schedule({ botId, input }: { botId: string; input: ScheduleInput }): Promise<string> {
    const name = input.name.trim().slice(0, ROUTINE_NAME_MAX)
    const plan = input.plan.trim().slice(0, ROUTINE_PLAN_MAX)
    if (!name || !plan) throw new HttpError(400, 'Give the routine a name and a plan.')
    if (!!input.at === !!input.cron) throw new HttpError(400, 'Send either at (one time) or cron (repeating), not both.')
    const old = input.replaces ? await db.selectFrom('routine').selectAll().where('id', '=', input.replaces).where('agent_id', '=', botId).executeTakeFirst() : undefined
    if (input.replaces && !old) throw new HttpError(404, `No routine ${input.replaces}. Call routine with no arguments to see yours.`)
    const given = z.safeParse(Origin, input.origin)
    if (!old && (!given.success || (given.data.platform === APP_PLATFORM && !CHAT_SESSION.test(given.data.chat_id)))) {
      throw new HttpError(400, "You can only set up routines from a chat you're in.")
    }
    const turn = await threadService.turnOf({ botId, origin: input.origin })
    if (!old && mainTurns.routineOf(turn?.workId)) throw new HttpError(409, "A routine can't set up another routine. Tell the person instead.")
    const once = !!input.at
    const cap = once ? MAX_ONCE : MAX_ACTIVE
    const active = await db.selectFrom('routine').select((eb) => eb.fn.countAll<number>().as('n')).where('agent_id', '=', botId).where('cron', once ? 'is' : 'is not', null).executeTakeFirstOrThrow()
    if (!old && Number(active.n) >= cap) throw new HttpError(409, `You already have ${cap} ${once ? 'one-time' : 'repeating'} routines. Cancel one with routine first.`)
    const now = new Date()
    const at = input.at ? timeOf({ value: input.at, field: 'at' }) : null
    if (at && at.getTime() < now.getTime() - 60_000) throw new HttpError(400, 'That time has passed. Pick a time in the future.')
    const endless = !!old?.cron && !old.until && !!input.cron
    const until = input.cron && !endless ? untilOf({ value: input.until, now }) : null
    const zone = old && input.cron === old.cron ? old.zone : null
    const nextRunAt = at ?? nextOf({ cron: checkedCron(input.cron ?? ''), zone, after: now })
    const fields = { name, plan, at, cron: input.cron ?? null, zone, until, next_run_at: nextRunAt }
    const row = old
      ? await db.updateTable('routine').set({ ...fields, failures: 0 }).where('id', '=', old.id).where('agent_id', '=', botId).returningAll().executeTakeFirstOrThrow()
      : await db.insertInto('routine').values({ id: newId('rt'), agent_id: botId, ...fields, origin: mainOrigin(botId), created_by: turn?.personId ?? null }).returningAll().executeTakeFirstOrThrow()
    changed({ name: old ? 'routine.updated' : 'routine.scheduled', botId, routineId: row.id, properties: { cron: row.cron, at: at?.toISOString() } })
    return `${old ? 'Changed' : 'Scheduled'} ${row.id}, next ${nextRunAt ? shortTime(nextRunAt) : 'never'}${row.cron ? ` (its cron runs in ${zone ?? settings.timeZone()})` : ''}. Each run reports in your chat. Use post_message only for destinations in the plan.${endless ? ' No end date, as the owner set it.' : ''}${row.cron && !endless ? ` It stops ${shortTime(new Date(row.until ?? now))} unless the owner turns on No end date at ${publicAddress()}/bots/${encodeURIComponent(botId)}/routines/${row.id}.` : ''}`
  },

  async listForBot({ botId }: { botId: string }): Promise<string> {
    const rows = await db.selectFrom('routine').selectAll().where('agent_id', '=', botId).orderBy('created_at').execute()
    if (!rows.length) return 'No routines.'
    return [`Times are in ${settings.timeZone()}.`, ...rows.map((row) => `${row.id} ${row.name} · ${row.cron ?? 'once'}${row.zone ? ` (cron in ${row.zone})` : ''} · ${row.next_run_at ? `next ${shortTime(new Date(row.next_run_at))}` : stoppedOf(row) ?? 'running now'}`)].join('\n')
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
    const rows = await db.selectFrom('routine').select(['id', 'cron', 'zone']).where('cron', 'is not', null).where('next_run_at', 'is not', null).execute()
    for (const row of rows) await db.updateTable('routine').set({ next_run_at: nextOf({ cron: row.cron ?? '', zone: row.zone, after: now }) }).where('id', '=', row.id).execute()
  },

  setTimeZone: async (zone: string): Promise<void> => {
    if (settings.timeZoneSet() && zone === settings.timeZone() || !validZone(zone)) return
    // Until the team has a time zone, bots write schedules in the server's. Those keep running at the times people know.
    if (!settings.timeZoneSet() && zone !== settings.timeZone()) await db.updateTable('routine').set({ zone: settings.timeZone() }).where('cron', 'is not', null).execute()
    await settings.setTimeZone(zone)
    await routineService.retime()
  },

  tick,

  async move({ id, to }: { id: string; to: string }): Promise<void> {
    await db.updateTable('routine').set({ agent_id: to, origin: mainOrigin(to) }).where('id', '=', id).returning('id').executeTakeFirstOrThrow()
    changed({ name: 'routine.moved', botId: to, routineId: id })
  },

  async runNow({ actor, botId, id }: { actor?: Caller; botId?: string; id: string }): Promise<Routine> {
    const row = await db.selectFrom('routine').selectAll().where('id', '=', id).$if(!!botId, (qb) => qb.where('agent_id', '=', botId ?? '')).executeTakeFirst()
    if (!row) throw new HttpError(404, botId ? `No routine ${id}. Call routine with no arguments to see yours.` : `There's no routine ${id}.`)
    if (actor) await editable({ actor, id: row.agent_id })
    if (!await fire({ row, now: new Date(), early: true })) throw new HttpError(409, 'This routine changed. Check its schedule and try again.')
    return routineOf({ ...row, run_status: null })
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

async function tick(now: Date): Promise<void> {
  const expired = await db.deleteFrom('routine').where('until', '<=', now).returningAll().execute()
  for (const row of expired) changed({ name: 'routine.ended', botId: row.agent_id, routineId: row.id, properties: { reason: 'until passed' } })
  const due = await db.selectFrom('routine').selectAll().where('next_run_at', '<=', now).orderBy('next_run_at').execute()
  for (const row of due) await fire({ row, now }).catch((err: unknown) => log.warn({ event: 'routine.fire_failed', routine: row.id, error: messageOf(err) }))
}

async function fire({ row, now, early = false }: { row: RoutineRow; now: Date; early?: boolean }): Promise<boolean> {
  const botId = row.agent_id
  const history = await mainTurns.routineRuns(row)
  const last = history.at(-1)
  if (early && (history.some(run => run.active) || (last?.status === 'open' && now.getTime() - Date.parse(last.at) < RUN_MS))) {
    throw new HttpError(409, `${row.name} is running now. Wait for this run to finish.`)
  }
  if (!underCap({ botId, now })) {
    if (early) throw new HttpError(409, `This bot already ran ${MAX_RUNS_A_DAY} routines today. Try again tomorrow.`)
    return false
  }
  const scheduledAt = early || !row.next_run_at ? now : new Date(row.next_run_at)
  const inserted = await main.receive({
    kind: 'routine', botId, routineId: row.id, scheduledAt,
    plan: runText(row, history.findLast(run => run.status === 'told')?.text),
    claim: async (tx) => {
      const eb = expressionBuilder<Database, 'routine'>()
      const unchanged = eb.and([
        eb('id', '=', row.id), eb('agent_id', '=', botId), eb('name', '=', row.name), eb('plan', '=', row.plan),
        eb('next_run_at', 'is not distinct from', row.next_run_at),
        eb('run_at', 'is not distinct from', row.run_at),
        eb('cron', 'is not distinct from', row.cron),
        eb('until', 'is not distinct from', row.until),
      ])
      const advance = row.cron
        ? tx.updateTable('routine').where(unchanged).set({
          run_status: null, run_text: null, run_at: now, failures: 0,
          next_run_at: early ? row.next_run_at : nextOf({ cron: row.cron, zone: row.zone, after: now }),
        }).returning('id')
        : tx.deleteFrom('routine').where(unchanged).returning('id')
      return !!await advance.executeTakeFirst()
    },
  })
  if (!inserted) return false
  changed({ name: 'routine.run', botId, routineId: row.id, properties: { run: mainTurns.occurrence(row.id, scheduledAt), status: 'open' } })
  if (!row.cron) changed({ name: 'routine.ended', botId, routineId: row.id, properties: { reason: 'ran once' } })
  return true
}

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

const mainOrigin = (botId: string) => JSON.stringify({ platform: APP_PLATFORM, chat_id: botId })

async function routineOf(row: RoutineRow): Promise<Routine> {
  const last = row.run_status === 'failed' && row.run_at
    ? { status: 'failed' as const, at: new Date(row.run_at).toISOString(), text: row.run_text }
    : (await mainTurns.routineRuns(row)).at(-1)
  return {
    id: row.id, object: 'routine', agentId: row.agent_id, name: row.name, plan: row.plan,
    at: iso(row.at), cron: row.cron, zone: row.zone ?? settings.timeZone(), until: iso(row.until),
    nextRunAt: iso(row.next_run_at), stopped: stoppedOf(row),
    last: last ? { at: last.at, status: last.status, text: last.text, ...'waiting' in last && last.waiting && { waiting: true } } : null,
    createdAt: new Date(row.created_at).toISOString(),
  }
}

function stoppedOf(row: RoutineRow): string | null {
  if (row.next_run_at || row.run_status !== 'failed') return null
  return row.cron ? 'Stopped after 3 failed tries' : 'Couldn\'t run'
}

function runText(row: RoutineRow, previous?: string | null): string {
  const end = row.cron ? ' When this is done for good, say so in one line, then cancel it with routine, its id and cancel.' : ' This runs once and ends by itself.'
  const last = previous ? `\nYour last post: """${previous}"""` : ''
  return `Routine ${row.id}: time for "${row.name}". Your plan: ${row.plan}${last}\n`
    + 'Tell the person about decisions, new blockers and results in this chat. If you delegate, review the result first. '
    + 'Use post_message only for destinations in the plan. '
    + `If nothing has changed and no one needs to act, reply exactly [SILENT].${end}`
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

function nextOf({ cron, zone, after }: { cron: string; zone: string | null; after: Date }): Date | null {
  return new Cron(cron, { timezone: zone ?? settings.timeZone(), paused: true }).nextRun(after)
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
