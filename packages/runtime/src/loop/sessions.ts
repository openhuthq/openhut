import { sql } from 'kysely'
import { db } from '../server/platform/db.ts'

export const sessions = {
  async get({ agentId, key }: { agentId: string; key: string }): Promise<string | null> {
    const row = await db.selectFrom('loop_session').select('session').where('agent_id', '=', agentId).where('key', '=', key).executeTakeFirst()
    return row?.session ?? null
  },

  async set({ agentId, key, session }: { agentId: string; key: string; session: string }): Promise<void> {
    await db.insertInto('loop_session').values({ agent_id: agentId, key, session })
      .onConflict((conflict) => conflict.columns(['agent_id', 'key']).doUpdateSet({ session, updated_at: sql`now()` })).execute()
  },
}
