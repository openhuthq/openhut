import { existsSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { errorText } from '../../../agentd/util.ts'

type Agents = { id: string; file: string }[]

// ponytail: Hermes keeps cost per session (sessions, session_model_usage), not per call, so a session that touched the window counts whole; exact once Hermes stores per-call cost.
const COST = 'SELECT COALESCE(SUM(estimated_cost_usd), 0) AS cost FROM sessions WHERE COALESCE(last_activity_at, started_at) >= ?'

export function usage({ agents, since }: { agents: Agents; since: number }): Record<string, number> {
  const costs: Record<string, number> = {}
  for (const { id, file } of agents) {
    const cost = query(file, (db) => Number(db.prepare(COST).get(since)?.cost ?? 0))
    if (cost !== undefined) costs[id] = cost
  }
  return costs
}

function query<T>(file: string, read: (db: DatabaseSync) => T): T | undefined {
  if (!existsSync(file)) return undefined
  try {
    const db = new DatabaseSync(file, { readOnly: true })
    try {
      return read(db)
    } finally {
      db.close()
    }
  } catch (e) {
    console.error(`${file}: ${errorText(e)}`)
    return undefined
  }
}
