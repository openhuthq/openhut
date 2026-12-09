import { agentd } from '../../server/platform/agentd.ts'
import { db } from '../../server/platform/db.ts'
import { log } from '../../server/platform/events.ts'
import { messageOf } from '../../server/platform/http-error.ts'
import { orgScope } from '../../server/platform/org-scope.ts'
import { settings } from '../../server/platform/settings.ts'
import { sleep } from '../../server/agents/sleep.ts'
import { credits } from './credits.cloud.ts'

const TICK_MS = 10 * 60_000

export const compute = {
  async charge(): Promise<void> {
    const { costs } = await agentd.costs()
    await orgScope.each(async () => {
      if (!settings.creditsKey()) return
      const rows = await db.selectFrom('agent').select(['id', 'compute_usd', 'awake']).execute()
      const owed = rows.flatMap((row) => (costs[row.id] ?? 0) > row.compute_usd ? [{ id: row.id, cost: costs[row.id]! }] : [])
      const usd = owed.reduce((sum, { id, cost }) => sum + cost - rows.find((row) => row.id === id)!.compute_usd, 0)
      if (usd > 0) await credits.grant({ usd: -usd })
      for (const { id, cost } of owed) await db.updateTable('agent').set({ compute_usd: cost }).where('id', '=', id).execute()
      if ((await credits.balance()).left > 0) return
      for (const row of rows.filter((each) => each.awake)) await sleep.rest(row.id)
    })
  },

  start(): void {
    setInterval(() => void compute.charge().catch((err: unknown) => log.warn({ event: 'compute.charge_failed', error: messageOf(err) })), TICK_MS).unref()
  },
}
