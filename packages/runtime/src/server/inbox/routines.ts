import type { Selectable } from 'kysely'
import { Cron } from 'croner'
import * as z from 'zod/mini'
import type { Deleted } from '@openhut/common/api.ts'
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
import { SILENT } from '../threads/thread-service.ts'
import { APP_PLATFORM } from '../../core/plugin.ts'
import type { Caller } from '../team/identity.ts'

const TICK_MS = 60_000
const PICKUP_MS = 5 * 60_000
const REPORT_MS = 30 * 60_000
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
export type Fired = { runId: string; routineId: string; agentId: string; text: string }

const ranToday = new Map<string, { day: string; count: number; capLogged: boolean }>()

export const routineService = {
  inRun: (agentId: string): Promise<boolean> => openRun(agentId),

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

  async picked({ agentId, runId }: { agentId: string; runId: string }): Promise<void> {
    const done = await db.updateTable('inbox_source').set({ run_picked_at: new Date() }).where('agent_id', '=', agentId).where('run_id', '=', runId).where('run_status', '=', 'open').returning('id').executeTakeFirst()
    if (!done) throw new HttpError(404, `No open run ${runId}.`)
    changed({ name: 'routine.run', agentId, routineId: done.id, properties: { run: runId, status: 'picked' } })
  },

  async report({ agentId, runId, said }: { agentId: string; runId: string; said: string }): Promise<void> {
    const row = await db.selectFrom('inbox_source').selectAll().where('agent_id', '=', agentId).where('run_id', '=', runId).where('run_status', '=', 'open').where('run_picked_at', 'is not', null).executeTakeFirst()
    if (!row) throw new HttpError(404, `No open run ${runId}.`)
    const status = SILENT.test(said) ? 'quiet' : 'told'
    changed({ name: 'routine.run', agentId, routineId: row.id, properties: { run: runId, status } })
    if (!row.cron) {
      await db.deleteFrom('inbox_source').where('id', '=', row.id).execute()
      await forget(row)
      changed({ name: 'routine.ended', agentId, routineId: row.id, properties: { reason: 'ran once' } })
      return
    }
    await db.updateTable('inbox_source').set({ run_status: status, ...status === 'told' && { run_text: said.slice(0, 2000) }, failures: 0 }).where('id', '=', row.id).execute()
  },

  async list({ actor, agentId }: { actor: Caller; agentId: string }): Promise<Routine[]> {
    const facts = await editable({ actor, id: agentId })
    if (facts.row) {
      const rows = await db.selectFrom('inbox_source').selectAll().where('agent_id', '=', agentId).where('kind', '=', 'schedule').orderBy('next_run_at', (ob) => ob.asc().nullsLast()).execute()
      return rows.map(routineOf)
    }
    const held = await recordsService.list({ collection: 'routine', workspace: facts.workspace, parent: agentId })
    return held.flatMap((each) => {
      const value = RoutineRecord.safeParse(each.value).data
      return value ? [routineOf({ ...value, at: dateOf(value.at), until: dateOf(value.until), id: each.id, agent_id: agentId, kind: 'schedule', secret: null, last_at: null, next_run_at: null, run_id: null, run_status: null, run_picked_at: null, run_at: null, run_text: null, failures: 0, threads: 'each', filter: null, fingerprint: null, thread: null, card: null, skipped: 0, created_at: new Date(value.createdAt) })] : []
    })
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

  tick: (now: Date): Promise<{ fired: Fired[]; failed: string[] }> => tickOnce(now),

  async runNow({ actor, agentId, id }: { actor?: Caller; agentId?: string; id: string }): Promise<Fired> {
    const row = await db.selectFrom('inbox_source').selectAll().where('id', '=', id).where('kind', '=', 'schedule').$if(!!agentId, (qb) => qb.where('agent_id', '=', agentId ?? '')).executeTakeFirst()
    if (!row) throw new HttpError(404, agentId ? `No routine ${id}. Call list_routines to see yours.` : `There's no routine ${id}.`)
    if (actor) await editable({ actor, id: row.agent_id })
    const agent = await db.selectFrom('agent').select(['name', 'wanted']).where('id', '=', row.agent_id).executeTakeFirstOrThrow()
    if (agent.wanted !== 'running') throw new HttpError(409, `${agent.name} is stopped. Start it, then run the routine.`)
    if (row.run_status === 'open') throw new HttpError(409, `${row.name} is running now. Wait for this run to finish.`)
    const run = await fire({ row, now: new Date(), early: true })
    if (run) return run
    const after = await db.selectFrom('inbox_source').select(['run_status', 'run_text']).where('id', '=', id).executeTakeFirst()
    if (after?.run_status === 'open') throw new HttpError(409, `${row.name} is running now. Wait for this run to finish.`)
    if (after?.run_status === 'failed' && after.run_text) throw new HttpError(409, `${row.name} couldn't run: ${after.run_text}`)
    throw new HttpError(409, `${agent.name} already ran ${MAX_RUNS_A_DAY} routines today. Try again tomorrow.`)
  },

  async get({ id }: { id: string }): Promise<Routine> {
    const row = await db.selectFrom('inbox_source').selectAll().where('id', '=', id).where('kind', '=', 'schedule').executeTakeFirstOrThrow()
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

async function tickOnce(now: Date): Promise<{ fired: Fired[]; failed: string[] }> {
  const expired = await db.deleteFrom('inbox_source').where('kind', '=', 'schedule').where('until', '<=', now).returningAll().execute()
  for (const row of expired) await forget(row)
  for (const row of expired) changed({ name: 'routine.ended', agentId: row.agent_id, routineId: row.id, properties: { reason: 'until passed' } })
  const failed = await sweep(now)
  const due = await db.selectFrom('inbox_source').selectAll().where('kind', '=', 'schedule').where('next_run_at', '<=', now).where((eb) => eb.or([eb('run_status', 'is', null), eb('run_status', '<>', 'open')])).orderBy('next_run_at').execute()
  const fired: Fired[] = []
  for (const row of due) {
    const run = await fire({ row, now })
    if (run) fired.push(run)
  }
  return { fired, failed }
}

async function fire({ row, now, early = false }: { row: RoutineRow; now: Date; early?: boolean }): Promise<Fired | undefined> {
  const agent = await db.selectFrom('agent').select(['id', 'wanted']).where('id', '=', row.agent_id).executeTakeFirst()
  if (agent?.wanted !== 'running') return undefined
  if (!underCap({ agentId: row.agent_id, now })) return undefined
  const runId = newId('ru')
  const origin = originOf(row)
  const refused = await placeOf({ agentId: row.agent_id, origin }).then(() => null, (err: unknown) => messageOf(err))
  const claimed = await db.updateTable('inbox_source').set((eb) => ({
    run_id: runId, run_status: refused ? 'failed' : 'open', run_at: now, run_picked_at: null, run_text: refused ?? (row.run_status === 'failed' ? null : row.run_text), next_run_at: nextRunOf({ row, now, early }),
    failures: refused ? eb('failures', '+', 1) : eb.ref('failures'),
  })).where('id', '=', row.id).where((eb) => eb.and([
    ...early ? [] : [eb('next_run_at', '<=', now)],
    eb.or([eb('run_status', 'is', null), eb('run_status', '<>', 'open')]),
  ])).returningAll().executeTakeFirst()
  if (!claimed) return undefined
  changed({ name: 'routine.run', agentId: row.agent_id, routineId: row.id, properties: { run: runId, status: refused ? 'failed' : 'open', reason: refused ?? undefined } })
  if (refused) {
    if (!claimed.cron || claimed.failures >= MAX_FAILURES) await db.updateTable('inbox_source').set({ next_run_at: null }).where('id', '=', row.id).execute()
    return undefined
  }
  return { runId, routineId: row.id, agentId: row.agent_id, text: runText(claimed) }
}

function nextRunOf({ row, now, early }: { row: RoutineRow; now: Date; early: boolean }): Date | null {
  if (early) return row.next_run_at
  return row.cron ? nextOf({ cron: row.cron, after: now }) : null
}

async function sweep(now: Date): Promise<string[]> {
  const stale = await db.selectFrom('inbox_source').select(['id', 'run_id', 'run_picked_at']).where('kind', '=', 'schedule').where('run_status', '=', 'open').where((eb) => eb.or([
    eb.and([eb('run_picked_at', 'is', null), eb('run_at', '<', new Date(now.getTime() - PICKUP_MS))]),
    eb('run_picked_at', '<', new Date(now.getTime() - REPORT_MS)),
  ])).execute()
  for (const row of stale) await fail({ routineId: row.id, runId: row.run_id ?? '', text: row.run_picked_at ? 'No answer in time.' : 'Not picked up.' })
  return stale.map((row) => row.run_id ?? '')
}

async function fail({ routineId, runId, text }: { routineId: string; runId: string; text: string }): Promise<void> {
  const row = await db.updateTable('inbox_source').set((eb) => ({ run_status: 'failed', run_text: text, failures: eb('failures', '+', 1) })).where('id', '=', routineId).where('run_id', '=', runId).returningAll().executeTakeFirst()
  if (!row) return
  changed({ name: 'routine.run', agentId: row.agent_id, routineId: row.id, properties: { run: runId, status: 'failed', reason: text } })
  if (!row.cron || row.failures >= MAX_FAILURES) await db.updateTable('inbox_source').set({ next_run_at: null }).where('id', '=', row.id).execute()
}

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
  const row = await db.selectFrom('inbox_source').select('id').where('agent_id', '=', agentId).where('run_status', '=', 'open').where('run_picked_at', 'is not', null).executeTakeFirst()
  return !!row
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

function routineOf(row: RoutineRow): Routine {
  const origin = originOf(row)
  return {
    id: row.id, object: 'routine', agentId: row.agent_id, name: row.name, plan: row.plan,
    at: iso(row.at), cron: row.cron, until: iso(row.until), platform: origin.platform, target: targetOf(origin), place: origin.place,
    nextRunAt: iso(row.next_run_at), stopped: stoppedOf(row),
    last: row.run_status && row.run_at ? { status: row.run_status, at: new Date(row.run_at).toISOString(), text: row.run_text } : null,
    createdAt: new Date(row.created_at).toISOString(),
  }
}

function stoppedOf(row: RoutineRow): string | null {
  if (row.next_run_at || row.run_status !== 'failed') return null
  return row.cron ? 'Stopped after 3 failed tries' : 'Couldn\'t run'
}

function runText(row: RoutineRow): string {
  const end = row.cron ? ' When this is done for good, say so in one line, then call cancel_routine.' : ' This runs once and ends by itself.'
  const last = row.run_text ? `\nYour last post: """${row.run_text}"""` : ''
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
