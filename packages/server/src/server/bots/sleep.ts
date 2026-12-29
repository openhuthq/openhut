import { sql } from 'kysely'
import { requireComputer } from '../team/compute-access.ts'
import { config } from '../platform/config.ts'
import { db } from '../platform/db.ts'
import { agentd, forgetStates } from '../../computers/runtime.ts'
import { emit } from '../platform/events.ts'
import { HttpError } from '../platform/http-error.ts'
import { turns } from '../threads/turns.ts'
import { botService } from './bot-service.ts'
import { durable } from '../../core/durable.ts'

const IDLE_MS = 3 * 60_000
const workUntil = new Map<string, number>()
const ENSURE_MS = 60_000
// Cover Boat's resume and setup budgets without abandoning a tool mid-wake.
export const WAIT_MS = 5 * 60_000
const LATER = sql<Date>`greatest(last_active_at, now())`
const STALE = sql<boolean>`coalesce(last_active_at, 'epoch') < now() - interval '30 seconds'`
const ensured = new Map<string, number>()
const waking = new Map<string, { promise: Promise<void>; callers: Set<string> }>()
const starting = new Map<string, Set<string>>()
const notify = (agentId: string, id: string) => emit({ name: 'thread.updated', target: { type: 'thread', id, agentId } })
const nap = durable<{ agentId: string }>('agent-sleep', 'latest', async ({ agentId }) => { await sleep.check(agentId) })

export const sleep = {
  isAwake: async (botId: string): Promise<boolean> => (await db.selectFrom('agent').select('awake').where('id', '=', botId).executeTakeFirst())?.awake === true,

  starting: (botId: string, threadId: string) => starting.get(botId)?.has(threadId) === true,

  // Renewed by the background checker, bounded even if a job is lost.
  hold(botId: string, job: string, ms: number) {
    const key = botId + '/' + job
    if (ms) workUntil.set(key, Date.now() + ms)
    else workUntil.delete(key)
  },

  async awake(botId: string, threadId?: string): Promise<void> {
    if (config.cloud) await requireComputer(botId)
    const under = waking.get(botId)
    if (under) {
      if (threadId && !under.callers.has(threadId)) {
        under.callers.add(threadId)
        if (starting.has(botId)) notify(botId, threadId)
      }
      return started(under.promise)
    }
    // Register before the database round trip so simultaneous requests join.
    const callers = new Set(threadId ? [threadId] : [])
    const wake = prepare(botId, callers).finally(() => {
      waking.delete(botId)
      if (starting.delete(botId)) for (const id of callers) notify(botId, id)
    })
    waking.set(botId, { promise: wake, callers })
    return started(wake)
  },

  async touch(botId: string): Promise<void> {
    await db.updateTable('agent').set({ last_active_at: LATER }).where('id', '=', botId).where(STALE).execute()
  },

  async rest(botId: string): Promise<void> {
    if (!turns.busy(botId)) await pause(botId)
  },

  pause,

  async boot(): Promise<void> {
    for (const { id } of await db.selectFrom('agent').select('id').where('awake', '=', true).execute()) await nap.send(id, { agentId: id }, { afterMs: IDLE_MS })
  },

  async check(botId: string, { now = Date.now() }: { now?: number } = {}): Promise<boolean> {
    const row = await db.selectFrom('agent').select(['awake', 'last_active_at']).where('id', '=', botId).executeTakeFirst()
    if (!row?.awake) return false
    const quiet = now - (row.last_active_at ? new Date(row.last_active_at).getTime() : 0)
    for (const [key, until] of workUntil) if (until <= now) workUntil.delete(key)
    const held = [...workUntil.keys()].some(key => key.startsWith(botId + '/'))
    if (held || waking.has(botId) || turns.busy(botId) || quiet < IDLE_MS) {
      await nap.send(botId, { agentId: botId }, { afterMs: Math.max(IDLE_MS - quiet, held ? 30_000 : 0) + 1000 })
      return false
    }
    await pause(botId)
    return true
  },
}

async function prepare(botId: string, callers: Set<string>): Promise<void> {
  const woke = await db.updateTable('agent').set({ awake: true, last_active_at: LATER }).where('id', '=', botId).where('awake', '=', false).returning('id').executeTakeFirst()
  if (!woke) {
    await db.updateTable('agent').set({ last_active_at: LATER }).where('id', '=', botId).execute()
    return ensure(botId)
  }
  starting.set(botId, callers)
  for (const id of callers) notify(botId, id)
  try {
    await up(botId)
  } catch (err) {
    await db.updateTable('agent').set({ awake: false }).where('id', '=', botId).execute()
    throw err
  }
  emit({ name: 'agent.woke', target: { type: 'agent', id: botId } })
  await nap.send(botId, { agentId: botId }, { afterMs: IDLE_MS })
}

// Everyone who needs the computer waits on one wake. It goes on after a caller stops waiting.
function started(wake: Promise<void>): Promise<void> {
  wake.catch(() => undefined)
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new HttpError(503, 'Your computer is still starting, so this did not run. Nothing is broken: wait a minute, then try it again.')), WAIT_MS)
  })
  return Promise.race([wake, late]).finally(() => clearTimeout(timer))
}

async function ensure(botId: string): Promise<void> {
  if (Date.now() - (ensured.get(botId) ?? 0) < ENSURE_MS || turns.busy(botId)) return
  if (await db.selectFrom('agent').select('id').where('id', '=', botId).executeTakeFirst()) await up(botId)
}

async function up(botId: string): Promise<void> {
  ensured.set(botId, Date.now())
  const { resumed } = await agentd.resume({ id: botId })
  if (!resumed) await botService.reapply({ id: botId })
  forgetStates()
}

async function pause(botId: string): Promise<void> {
  const slept = await db.updateTable('agent').set({ awake: false }).where('id', '=', botId).where('awake', '=', true).returning('id').executeTakeFirst()
  if (!slept) return
  try {
    await agentd.pause({ id: botId })
  } catch (error) {
    await db.updateTable('agent').set({ awake: true }).where('id', '=', botId).execute()
    throw error
  }
  forgetStates()
  emit({ name: 'agent.paused', target: { type: 'agent', id: botId } })
  const again = await db.selectFrom('agent').select('awake').where('id', '=', botId).executeTakeFirst()
  if (again?.awake) {
    if (config.cloud) await requireComputer(botId)
    await agentd.resume({ id: botId })
  }
}
