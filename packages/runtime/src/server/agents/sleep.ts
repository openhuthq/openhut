import { sql } from 'kysely'
import { db } from '../platform/db.ts'
import { agentd, forgetStates } from '../platform/agentd.ts'
import { emit } from '../platform/events.ts'
import { turns } from '../threads/turns.ts'
import { agentService } from './agent-service.ts'
import { durable } from '../../core/durable.ts'

export const IDLE_MS = 10 * 60_000
export const CAP_MS = 2 * 60 * 60_000
export const PREWAKE_MS = 2 * 60_000
const TOUCH_MS = 30_000
export const BOX_PROCESSES = /^(tini|docker-init|sleep|node|agent-browser|chrome|chromium|chrome_crashpad.*|Xvnc|websockify)$/

const LATER = sql<Date>`greatest(last_active_at, now())`
const ENSURE_MS = 60_000
const ensured = new Map<string, number>()
const nap = durable<{ agentId: string }>('agent-sleep', 'latest', async ({ agentId }) => { await sleep.check(agentId) })
const touched = new Map<string, number>()
const prewoken = new Map<string, number>()

export const sleep = {
  async awake(agentId: string): Promise<void> {
    touched.set(agentId, Date.now())
    const row = await db.updateTable('agent').set({ awake: true, last_active_at: new Date() }).where('id', '=', agentId).where('awake', '=', false).returning(['id']).executeTakeFirst()
    if (!row) {
      await db.updateTable('agent').set({ last_active_at: LATER }).where('id', '=', agentId).execute()
      return ensure(agentId)
    }
    try {
      await up({ id: agentId })
    } catch (err) {
      await db.updateTable('agent').set({ awake: false }).where('id', '=', agentId).execute()
      throw err
    }
    emit({ name: 'agent.woke', target: { type: 'agent', id: agentId } })
    await nap.send(agentId, { agentId }, { afterMs: IDLE_MS })
  },

  async touch(agentId: string): Promise<void> {
    if (Date.now() - (touched.get(agentId) ?? 0) < TOUCH_MS) return
    touched.set(agentId, Date.now())
    await db.updateTable('agent').set({ last_active_at: LATER }).where('id', '=', agentId).execute()
  },

  async wake(agentId: string): Promise<boolean> {
    if (Date.now() - (prewoken.get(agentId) ?? 0) < PREWAKE_MS) return false
    prewoken.set(agentId, Date.now())
    await sleep.awake(agentId)
    return true
  },

  async rest(agentId: string): Promise<void> {
    const row = await db.selectFrom('agent').select(['id']).where('id', '=', agentId).executeTakeFirst()
    if (row && !turns.busy(agentId)) await pause(row)
  },

  // An automatic pause (out of credits): never under a turn, a Claude Code or Codex run, or a process the agent left running.
  async restIfIdle(agentId: string): Promise<boolean> {
    const row = await db.selectFrom('agent').select(['id']).where('id', '=', agentId).executeTakeFirst()
    if (!row || await working(row)) return false
    await pause(row)
    return true
  },

  async boot(): Promise<void> {
    for (const row of await db.selectFrom('agent').select('id').where('awake', '=', true).execute()) await nap.send(row.id, { agentId: row.id }, { afterMs: IDLE_MS })
  },

  async check(agentId: string, { now = Date.now() }: { now?: number } = {}): Promise<boolean> {
    const row = await db.selectFrom('agent').select(['id', 'awake', 'last_active_at']).where('id', '=', agentId).executeTakeFirst()
    if (!row?.awake) return false
    const quiet = now - (row.last_active_at ? new Date(row.last_active_at).getTime() : 0)
    const later = (ms: number) => nap.send(agentId, { agentId }, { afterMs: ms }).then(() => false)
    if (turns.busy(agentId)) return later(IDLE_MS)
    if (quiet < IDLE_MS) return later(IDLE_MS - quiet + 1000)
    if (quiet < CAP_MS && await backgrounded(row).catch(() => true)) return later(IDLE_MS)
    if (turns.busy(agentId)) return later(IDLE_MS)
    await pause(row)
    return true
  },
}

async function ensure(agentId: string): Promise<void> {
  if (Date.now() - (ensured.get(agentId) ?? 0) < ENSURE_MS || turns.busy(agentId)) return
  const row = await db.selectFrom('agent').select(['id']).where('id', '=', agentId).executeTakeFirst()
  if (row) await up(row)
}

async function up(row: { id: string }): Promise<void> {
  ensured.set(row.id, Date.now())
  const { resumed } = await agentd.resume({ id: row.id })
  if (!resumed) await agentService.reapply({ id: row.id })
  forgetStates()
}

async function working(row: { id: string }): Promise<boolean> {
  if (turns.busy(row.id)) return true
  if (await db.selectFrom('delegation').select('thread_id').where('lead_id', '=', row.id).where('status', '=', 'working').executeTakeFirst()) return true
  return backgrounded(row).catch(() => true)
}

async function backgrounded(row: { id: string }): Promise<boolean> {
  const { processes } = await agentd.processes({ id: row.id })
  return processes.some((name) => !BOX_PROCESSES.test(name))
}

async function pause(row: { id: string }): Promise<void> {
  const slept = await db.updateTable('agent').set({ awake: false }).where('id', '=', row.id).where('awake', '=', true).returning('id').executeTakeFirst()
  if (!slept) return
  await agentd.pause({ id: row.id })
  forgetStates()
  emit({ name: 'agent.paused', target: { type: 'agent', id: row.id } })
  const again = await db.selectFrom('agent').select('awake').where('id', '=', row.id).executeTakeFirst()
  if (again?.awake) await agentd.resume({ id: row.id })
}
