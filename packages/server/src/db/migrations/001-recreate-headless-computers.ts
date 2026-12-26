import { agentd } from '../../computers/runtime.ts'
import { db } from '../../server/platform/db.ts'
import { log } from '../../server/platform/events.ts'
import { messageOf } from '../../server/platform/http-error.ts'
import type { Migration } from './index.ts'

export const recreateHeadlessComputers: Migration = {
  id: '001-recreate-headless-computers',
  async run() {
    const bots = await db.selectFrom('agent').select(['id', 'awake']).where('computer_id', 'is', null).execute()
    for (const bot of bots) {
      try {
        await agentd.remove({ id: bot.id })
        if (bot.awake) await db.updateTable('agent').set({ awake: false }).where('id', '=', bot.id).execute()
      } catch (err) {
        log.warn({ event: 'migration.computer_remove_failed', agent: bot.id, error: messageOf(err) })
      }
    }
  },
}
