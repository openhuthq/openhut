import { sql } from 'kysely'
import { requireComputer } from '../team/compute-access.ts'
import { config } from '../platform/config.ts'
import { db } from '../platform/db.ts'
import { agentd, forgetStates } from '../platform/agentd.ts'
import { emit } from '../platform/events.ts'
import { turns } from '../threads/turns.ts'
import { botService } from './bot-service.ts'
import { durable } from '../../core/durable.ts'

export const IDLE_MS = 10 * 60_000
export const CAP_MS = 2 * 60 * 60_000
export const PREWAKE_MS = 2 * 60_000
const TOUCH_MS = 30_000
export const BOX_PROCESSES = /^(tini|docker-init|sleep|node|agent-browser|chrome|chromium|chrome_crashpad.*|Xvnc|websockify)$/

const LATER = sql<Date>`greatest(last_active_at, now())`
const ENSURE_MS = 60_000
const ensured = new Map<string, number>()
const nap = durable<{ agentId: string }>('agent-sleep', 'latest', async ({ agentId: botId }) => { await sleep.check(botId) })
const touched = new Map<string, number>()
const prewoken = new Map<string, number>()

export const sleep = {
  async awake(botId: string): Promise<void> {
    if (config.cloud) await requireComputer(botId)
    touched.set(botId, Date.now())
    const row = await db.updateTable('agent').set({ awake: true, last_active_at: new Date() }).where('id', '=', botId).where('awake', '=', false).returning(['id']).executeTakeFirst()
    if (!row) {
      await db.updateTable('agent').set({ last_active_at: LATER }).where('id', '=', botId).execute()
      return ensure(botId)
    }
    try {
      await up({ id: botId })
    } catch (err) {
      await db.updateTable('agent').set({ awake: false }).where('id', '=', botId).execute()
      throw err
    }
    emit({ name: 'agent.woke', target: { type: 'agent', id: botId } })
    await nap.send(botId, { agentId: botId }, { afterMs: IDLE_MS })
  },

  async touch(botId: string): Promise<void> {
    if (Date.now() - (touched.get(botId) ?? 0) < TOUCH_MS) return
    touched.set(botId, Date.now())
    await db.updateTable('agent').set({ last_active_at: LATER }).where('id', '=', botId).execute()
  },

  async wake(botId: string): Promise<boolean> {
    if (Date.now() - (prewoken.get(botId) ?? 0) < PREWAKE_MS) return false
    await sleep.awake(botId)
    prewoken.set(botId, Date.now())
    return true
  },

  async rest(botId: string): Promise<void> {
    const row = await db.selectFrom('agent').select(['id']).where('id', '=', botId).executeTakeFirst()
    if (row && !turns.busy(botId)) await pause(row)
  },

  async suspend(botId: string): Promise<void> {
    prewoken.delete(botId)
    await pause({ id: botId })
  },

  async boot(): Promise<void> {
    for (const row of await db.selectFrom('agent').select('id').where('awake', '=', true).execute()) await nap.send(row.id, { agentId: row.id }, { afterMs: IDLE_MS })
  },

  async check(botId: string, { now = Date.now() }: { now?: number } = {}): Promise<boolean> {
    const row = await db.selectFrom('agent').select(['id', 'awake', 'last_active_at']).where('id', '=', botId).executeTakeFirst()
    if (!row?.awake) return false
    const quiet = now - (row.last_active_at ? new Date(row.last_active_at).getTime() : 0)
    const later = (ms: number) => nap.send(botId, { agentId: botId }, { afterMs: ms }).then(() => false)
    if (turns.busy(botId)) return later(IDLE_MS)
    if (quiet < IDLE_MS) return later(IDLE_MS - quiet + 1000)
    if (quiet < CAP_MS && await backgrounded(row).catch(() => true)) return later(IDLE_MS)
    if (turns.busy(botId)) return later(IDLE_MS)
    await pause(row)
    return true
  },
}

async function ensure(botId: string): Promise<void> {
  if (Date.now() - (ensured.get(botId) ?? 0) < ENSURE_MS || turns.busy(botId)) return
  const row = await db.selectFrom('agent').select(['id']).where('id', '=', botId).executeTakeFirst()
  if (row) await up(row)
}

async function up(row: { id: string }): Promise<void> {
  ensured.set(row.id, Date.now())
  const { resumed } = await agentd.resume({ id: row.id })
  if (!resumed) await botService.reapply({ id: row.id })
  forgetStates()
}

async function backgrounded(row: { id: string }): Promise<boolean> {
  const { processes } = await agentd.processes({ id: row.id })
  return processes.some((name) => !BOX_PROCESSES.test(name))
}

async function pause(row: { id: string }): Promise<void> {
  const slept = await db.updateTable('agent').set({ awake: false }).where('id', '=', row.id).where('awake', '=', true).returning('id').executeTakeFirst()
  if (!slept) return
  try {
    await agentd.pause({ id: row.id })
  } catch (error) {
    // Leave the computer eligible for another pause when the meter is next read.
    await db.updateTable('agent').set({ awake: true }).where('id', '=', row.id).execute()
    throw error
  }
  forgetStates()
  emit({ name: 'agent.paused', target: { type: 'agent', id: row.id } })
  const again = await db.selectFrom('agent').select('awake').where('id', '=', row.id).executeTakeFirst()
  if (again?.awake) {
    if (config.cloud) await requireComputer(row.id)
    await agentd.resume({ id: row.id })
  }
}
