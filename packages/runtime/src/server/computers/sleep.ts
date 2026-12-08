import { sql } from 'kysely'
import { db } from '../platform/db.ts'
import { agentd } from '../platform/agentd.ts'
import { log } from '../platform/events.ts'
import { messageOf } from '../platform/http-error.ts'
import { HERE } from '../team/home.ts'
import { turns } from '../threads/turns.ts'
import { agentService } from '../agents/agent-service.ts'

export const IDLE_MS = 10 * 60_000
export const CAP_MS = 2 * 60 * 60_000
export const PREWAKE_MS = 2 * 60_000
const TOUCH_MS = 30_000
export const HARNESS_PROCESSES = /^(tini|docker-init|sleep|hermes|python3?(\.\d+)?|uv|node|claude|claude-agent-acp|agent-browser|chrome|chromium|chrome_crashpad.*|Xvfb)$/

const LATER = sql<Date>`greatest(last_active_at, now())`
const touched = new Map<string, number>()
const prewoken = new Map<string, number>()

export const sleep = {
  async awake(agentId: string): Promise<void> {
    touched.set(agentId, Date.now())
    const row = await db.updateTable('agent').set({ awake: true, last_active_at: new Date() }).where('id', '=', agentId).where('awake', '=', false).returning(['id', 'runs_on']).executeTakeFirst()
    if (!row) return void await db.updateTable('agent').set({ last_active_at: LATER }).where('id', '=', agentId).execute()
    try {
      const { resumed } = await agentd.resume({ id: agentId, on: row.runs_on ?? HERE })
      if (!resumed) await agentService.reapply({ id: agentId })
    } catch (err) {
      await db.updateTable('agent').set({ awake: false }).where('id', '=', agentId).execute()
      throw err
    }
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
    const row = await db.selectFrom('agent').select(['id', 'runs_on']).where('id', '=', agentId).executeTakeFirst()
    if (row && !turns.busy(agentId)) await pause(row)
  },

  async sweep({ now = Date.now() }: { now?: number } = {}): Promise<string[]> {
    const rows = await db.selectFrom('agent').select(['id', 'runs_on', 'awake', 'last_active_at']).execute()
    const paused: string[] = []
    for (const row of rows) {
      if (!row.awake || turns.busy(row.id)) continue
      const quiet = now - (row.last_active_at ? new Date(row.last_active_at).getTime() : 0)
      if (quiet < IDLE_MS) continue
      if (quiet < CAP_MS && await backgrounded(row).catch(() => true)) continue
      await pause(row).then(() => paused.push(row.id), (err: unknown) => log.warn({ event: 'sleep.pause_failed', agent: row.id, error: messageOf(err) }))
    }
    return paused
  },
}

async function backgrounded(row: { id: string; runs_on: string | null }): Promise<boolean> {
  const { processes } = await agentd.processes({ id: row.id, on: row.runs_on ?? HERE })
  return processes.some((name) => !HARNESS_PROCESSES.test(name))
}

async function pause(row: { id: string; runs_on: string | null }): Promise<void> {
  const slept = await db.updateTable('agent').set({ awake: false }).where('id', '=', row.id).where('awake', '=', true).returning('id').executeTakeFirst()
  if (!slept) return
  await agentd.pause({ id: row.id, on: row.runs_on ?? HERE })
  log.info({ event: 'agent.paused', agent: row.id })
  const again = await db.selectFrom('agent').select('awake').where('id', '=', row.id).executeTakeFirst()
  if (again?.awake) await agentd.resume({ id: row.id, on: row.runs_on ?? HERE })
}
