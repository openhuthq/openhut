import { sql } from 'kysely'
import type { Harness } from '../server/platform/agentd.ts'
import { agentd } from '../server/platform/agentd.ts'
import { db } from '../server/platform/db.ts'

type Key = { agentId: string; harness: Harness; key: string }

export const acpSessions = {
  async get({ agentId, harness, key }: Key): Promise<string | null> {
    const row = await db.selectFrom('acp_session').select('session').where('agent_id', '=', agentId).where('harness', '=', harness).where('key', '=', key).executeTakeFirst()
    if (row) return row.session
    const legacy = await agentd.acpSession({ id: agentId, key }).then((reply) => reply.session, () => null)
    if (legacy) await acpSessions.set({ agentId, harness, key, session: legacy })
    return legacy
  },

  async set({ agentId, harness, key, session }: Key & { session: string }): Promise<void> {
    await db.insertInto('acp_session').values({ agent_id: agentId, harness, key, session })
      .onConflict((conflict) => conflict.columns(['agent_id', 'harness', 'key']).doUpdateSet({ session, updated_at: sql`now()` })).execute()
  },
}
