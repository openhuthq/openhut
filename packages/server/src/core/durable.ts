import { PgBoss, fromPglite } from 'pg-boss'
import { store } from '../server/platform/db.ts'
import { config } from '../server/platform/config.ts'
import { log } from '../server/platform/events.ts'
import { messageOf } from '../server/platform/http-error.ts'
import { HOME_ORG, orgScope } from '../server/platform/org-scope.ts'

type Mode = 'latest' | 'each'
type Run<T> = (data: T, job: { last: boolean; attempt: number }) => Promise<void>
type Task = { name: string; mode: Mode; run: Run<never>; backoff: boolean }

const RETRIES = 5
const tasks: Task[] = []
let boss: PgBoss | undefined

export function durable<T extends object>(name: string, mode: Mode, run: Run<T>, { backoff = false }: { backoff?: boolean } = {}): { send: (key: string, data: T, options?: { afterMs?: number }) => Promise<void> } {
  tasks.push({ name, mode, run: run as Run<never>, backoff })
  return {
    async send(key, data, { afterMs } = {}) {
      if (config.durableInline) return afterMs ? undefined : run(data, { last: true, attempt: 0 })
      if (!boss) throw new Error(`Durable tasks aren't started yet, so ${name} can't run.`)
      const sent = await boss.send(name, { ...data, org_id: orgScope.current() }, { ...mode === 'latest' ? { singletonKey: key } : { group: { id: key } }, ...afterMs && { startAfter: Math.ceil(afterMs / 1000) } })
      if (!sent && mode === 'each') throw new Error(`Could not schedule ${name}.`)
    },
  }
}

export async function startDurable(): Promise<void> {
  const options = { schedule: false, superviseIntervalSeconds: 5 }
  boss = new PgBoss(store.kind === 'postgres' ? { ...options, connectionString: config.databaseUrl, max: 5 } : { ...options, db: fromPglite(store.pglite), backend: 'pglite' })
  boss.on('error', (err: unknown) => log.warn({ event: 'durable.error', error: messageOf(err) }))
  await boss.start()
  for (const task of tasks) {
    await boss.createQueue(task.name, { policy: task.mode === 'latest' ? 'stately' : 'standard', retryLimit: RETRIES, retryDelay: 2, retryBackoff: task.backoff, heartbeatSeconds: 15 })
    const dead = (await boss.findJobs(task.name)).filter((job) => job.state === 'active').map((job) => job.id)
    if (dead.length) await boss.fail(task.name, dead, { reason: 'The server restarted while this ran.' })
    await boss.work(task.name, { localConcurrency: 4, includeMetadata: true, pollingIntervalSeconds: 0.5, groupConcurrency: task.mode === 'each' ? 1 : undefined }, async ([job]) => {
      const { org_id: org, ...data } = job.data as { org_id?: string }
      await orgScope.run(org ?? HOME_ORG, () => task.run(data as never, { last: job.retryCount >= job.retryLimit, attempt: job.retryCount }))
    })
  }
}

export async function stopDurable(): Promise<void> {
  await boss?.stop({ graceful: false })
  boss = undefined
}
