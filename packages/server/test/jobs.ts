import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import { query } from '../src/server/platform/db.ts'

export async function skipRetryDelay(queue: string) {
  const { changed } = await query('update pgboss.queue set retry_delay = 0 where name = $1 and retry_delay = 2', [queue])
  assert.equal(changed, 1, queue)
}

export async function waitForJobs(queue: string) {
  const end = Date.now() + 20_000
  for (;;) {
    const { rows } = await query<{ state: string }>('select state from pgboss.job where name = $1', [queue])
    if (rows.length && rows.every(job => job.state === 'completed')) return
    assert.ok(Date.now() < end, `Timed out waiting for ${queue}: ${rows.map(job => job.state).join(', ')}`)
    await sleep(50)
  }
}
