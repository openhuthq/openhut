import type { Selectable } from 'kysely'
import type { ConnectionEvent, ListConnectionEvents } from '@openhut/common/connections/connection.ts'
import { db } from '../../server/platform/db.ts'
import type { Database } from '../../server/platform/db-schema.ts'
import { HttpError } from '../../server/platform/http-error.ts'
import { botService } from '../../server/bots/bot-service.ts'
import type { Caller } from '../../server/team/identity.ts'
import { roster } from '../../server/team/people.ts'
import { providers } from '../models/providers/index.ts'

const DEFAULT_LIMIT = 10
// The gateway also logs every request to the model, which is the bot thinking, not something it did.
const MODEL_CALLS = Object.values(providers).map(({ upstream }) => `${upstream.name} %`)

export const connectionEventService = {
  async list({ actor, query }: { actor: Caller; query: ListConnectionEvents }): Promise<{ data: ConnectionEvent[]; hasMore: boolean }> {
    if (!query.connectionId && !query.agentId) throw new HttpError(400, 'Pass a connectionId or an agentId to list its calls.', { param: 'connectionId' })
    if (query.agentId) await requireReadableBot({ actor, botId: query.agentId })
    const visible = query.agentId ? undefined : [...await botService.visibleIds({ actor })]
    if (visible && !visible.length) return { data: [], hasMore: false }
    const limit = query.limit ?? DEFAULT_LIMIT
    let select = db.selectFrom('tool_call as e').leftJoin('agent as a', 'a.id', 'e.agent_id').leftJoin(roster('p'), 'p.id', 'e.approved_by')
      .select(['e.id', 'e.at', 'e.connection_id', 'e.agent_id', 'a.name', 'e.tool', 'e.reason', 'e.outcome', 'e.ms', 'e.approved_by', 'p.name as approver', 'p.email as approver_email'])
      .orderBy('e.id', 'desc').limit(limit + 1)
    if (visible) select = select.where('e.agent_id', 'in', visible)
    if (query.connectionId) select = select.where('e.connection_id', '=', query.connectionId)
    if (query.agentId) select = select.where('e.agent_id', '=', query.agentId)
    for (const calls of MODEL_CALLS) select = select.where('e.tool', 'not like', calls)
    if (query.startingAfter) select = select.where('e.id', '<', query.startingAfter)
    const rows = await select.execute()
    return { data: rows.slice(0, limit).map(eventOf), hasMore: rows.length > limit }
  },
}

async function requireReadableBot({ actor, botId }: { actor: Caller; botId: string }): Promise<void> {
  const exists = await db.selectFrom('agent').select('id').where('id', '=', botId).executeTakeFirst()
  if (!exists) return
  await botService.requireUse({ actor, id: botId })
}

function eventOf(row: Pick<Selectable<Database['tool_call']>, 'id' | 'at' | 'connection_id' | 'agent_id' | 'tool' | 'reason' | 'outcome' | 'ms' | 'approved_by'> & { name: string | null; approver: string | null; approver_email: string | null }): ConnectionEvent {
  return {
    id: String(row.id), object: 'tool_call', at: new Date(row.at).toISOString(), connectionId: row.connection_id, agentId: row.agent_id,
    agentName: row.name ?? 'deleted bot', tool: row.tool, reason: row.reason, outcome: row.outcome, approvedBy: row.approved_by ? row.approver || row.approver_email || 'someone' : null, ms: row.ms,
  }
}
