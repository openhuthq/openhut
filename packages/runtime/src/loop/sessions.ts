import { sql } from 'kysely'
import { db } from '../server/platform/db.ts'

const LOOP = 'pi'

export const sessions = {
  async get({ agentId, key }: { agentId: string; key: string }): Promise<string | null> {
    const row = await db.selectFrom('acp_session').select('session').where('agent_id', '=', agentId).where('harness', '=', LOOP).where('key', '=', key).executeTakeFirst()
    return row?.session ?? null
  },

  async set({ agentId, key, session }: { agentId: string; key: string; session: string }): Promise<void> {
    await db.insertInto('acp_session').values({ agent_id: agentId, harness: LOOP, key, session })
      .onConflict((conflict) => conflict.columns(['agent_id', 'harness', 'key']).doUpdateSet({ session, updated_at: sql`now()` })).execute()
  },
}
