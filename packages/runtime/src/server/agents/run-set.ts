import { agentService } from './agent-service.ts'
import { db } from '../platform/db.ts'
import { log } from '../platform/events.ts'
import { messageOf } from '../platform/http-error.ts'
import { apply } from './apply.ts'
import { orgScope } from '../platform/org-scope.ts'

const START_MS = 5_000

export const runSet = {
  async start(): Promise<void> {
    runSet.watch()
    const done = orgScope.each(() => runSet.refresh()).catch((err: unknown) => log.warn({ event: 'run_set.refresh_failed', error: messageOf(err) }))
    await Promise.race([done, new Promise((resolve) => setTimeout(resolve, START_MS).unref())])
  },

  watch(): void {
    apply.use((id) => settle(id))
  },

  async refresh(): Promise<void> {
    for (const { id } of await db.selectFrom('agent').select('id').execute()) await apply.request(id).catch((err: unknown) => log.warn({ event: 'run_set.apply_failed', agent: id, error: messageOf(err) }))
  },

  settle: (id: string): Promise<void> => settle(id),
}

async function settle(id: string): Promise<void> {
  if (await db.selectFrom('agent').select('id').where('id', '=', id).executeTakeFirst()) await agentService.reapply({ id })
}

runSet.watch()
