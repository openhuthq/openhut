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

export const IDLE_MS = 3 * 60_000
const ENSURE_MS = 60_000
export const WAIT_MS = 2 * 60_000
const LATER = sql<Date>`greatest(last_active_at, now())`
const STALE = sql<boolean>`coalesce(last_active_at, 'epoch') < now() - interval '30 seconds'`
const ensured = new Map<string, number>()
const waking = new Map<string, Promise<void>>()
const nap = durable<{ agentId: string }>('agent-sleep', 'latest', async ({ agentId }) => { await sleep.check(agentId) })

export const sleep = {
  async awake(botId: string): Promise<void> {
    if (config.cloud) await requireComputer(botId)
    const under = waking.get(botId)
    if (under) return started(under)
    const woke = await db.updateTable('agent').set({ awake: true, last_active_at: LATER }).where('id', '=', botId).where('awake', '=', false).returning('id').executeTakeFirst()
    if (!woke) {
      await db.updateTable('agent').set({ last_active_at: LATER }).where('id', '=', botId).execute()
      return ensure(botId)
    }
    const wake = wakeUp(botId).finally(() => waking.delete(botId))
    waking.set(botId, wake)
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
    if (turns.busy(botId) || quiet < IDLE_MS) {
      await nap.send(botId, { agentId: botId }, { afterMs: Math.max(IDLE_MS - quiet, 0) + 1000 })
      return false
    }
    await pause(botId)
    return true
  },
}

async function wakeUp(botId: string): Promise<void> {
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
