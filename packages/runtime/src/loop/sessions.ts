import { sql } from 'kysely'
import { db } from '../server/platform/db.ts'

export const sessions = {
  async get({ botId, key }: { botId: string; key: string }): Promise<string | null> {
    const row = await db.selectFrom('loop_session').select('session').where('agent_id', '=', botId).where('key', '=', key).executeTakeFirst()
    return row?.session ?? null
  },

  async set({ botId, key, session }: { botId: string; key: string; session: string }): Promise<void> {
    await db.insertInto('loop_session').values({ agent_id: botId, key, session })
      .onConflict((conflict) => conflict.columns(['agent_id', 'key']).doUpdateSet({ session, updated_at: sql`now()` })).execute()
  },
}
