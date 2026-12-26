import { test } from 'node:test'
import assert from 'node:assert/strict'
import { changeThreads, EMPTY, recover, running, type Outcome, type Target } from '../../src/db/settle.ts'
import type { SourcedThread } from '../../src/lib/places.ts'

const thread = (id: string, archived = false) => ({ id, agentId: 'agent', title: 'Release notes', archived } as SourcedThread)
const ids = (threads: Target[]) => threads.map((row) => row.id)
const failed = () => Promise.reject(new Error('Offline.'))
const batch = { bulk: true, settled: true, tracked: false }

test('a late success after a rejection counts once, retry and reopen target disjoint IDs', async () => {
  const calls: string[] = []
  const slow = Promise.withResolvers<SourcedThread>()
  const pending = changeThreads({
    threads: [thread('a'), thread('b'), thread('c'), thread('a')],
    write: async ({ id }) => {
      calls.push(id)
      if (id === 'a') return failed()
      if (id === 'b') return slow.promise
      return thread(id, true)
    },
    read: async ({ id }) => thread(id),
  })
  slow.resolve(thread('b', true))
  const outcome = await pending
  assert.deepEqual(calls, ['a', 'b', 'c'])
  const partial = recover({ ...batch, outcome, before: EMPTY })
  assert.deepEqual(ids(partial.batch), ['b', 'c'])
  assert.deepEqual(partial.failures.map((item) => item.thread.id), ['a'])
  const retry = await changeThreads({
    threads: partial.failures.map((item) => item.thread),
    read: failed,
    write: async ({ id }) => { calls.push(id); return thread(id, true) },
  })
  assert.deepEqual(calls, ['a', 'b', 'c', 'a'])
  const complete = recover({ ...batch, before: partial, outcome: retry, retry: partial.batchId })
  assert.deepEqual(ids(complete.batch).sort(), ['a', 'b', 'c'])
  assert.deepEqual(complete.failures, [])
  const inverse = await changeThreads({
    threads: complete.batch,
    settled: false,
    read: async ({ id }) => thread(id, true),
    write: async ({ id }) => id === 'c' ? failed() : thread(id),
  })
  const recovered = recover({ ...batch, before: complete, outcome: inverse, settled: false })
  assert.deepEqual(ids(recovered.batch), ['c'])
  assert.equal(recovered.failures[0].total, 3)
  assert.deepEqual(recovered.failures.map((item) => [item.thread.id, item.settled]), [['c', false]])
})

test('lost responses require checking before retry and cannot offer unconfirmed reopen', async () => {
  const outcome = await changeThreads({ threads: [thread('lost'), thread('unknown')], write: failed, read: async ({ id }) => id === 'lost' ? thread(id, true) : failed() })
  const partial = recover({ ...batch, before: EMPTY, outcome })
  assert.deepEqual(ids(partial.batch), ['lost'])
  assert.deepEqual(ids(outcome.unknown), ['unknown'])
  let writes = 0
  const checked = await changeThreads({
    threads: outcome.unknown, checkOnly: true,
    write: () => { writes++; return failed() },
    read: async ({ id }) => thread(id, true),
  })
  assert.equal(writes, 0)
  assert.deepEqual(ids(recover({ ...batch, before: partial, outcome: checked, retry: partial.batchId }).batch).sort(), ['lost', 'unknown'])
})

test('a failed last sub-bot stays open, and a failed inverse retains recovery', () => {
  const tracked = { ...batch, bulk: false, tracked: true }
  const outcome: Outcome = { failed: [thread('last')], confirmed: [], unknown: [] }
  const first = recover({ ...tracked, before: EMPTY, outcome })
  assert.deepEqual(first.recent, [])
  assert.equal(first.failures[0].thread.id, 'last')
  const settled = recover({ ...tracked, before: first, outcome: { ...outcome, confirmed: [thread('last', true)], failed: [] } })
  assert.deepEqual(ids(settled.recent), ['last'])
  assert.deepEqual(settled.failures, [])
  const inverse = recover({ ...tracked, settled: false, before: settled, outcome: { ...outcome, failed: [thread('last', true)] } })
  assert.deepEqual(ids(inverse.recent), ['last'])
  assert.equal(inverse.failures[0].settled, false)
})

test('simultaneous duplicate commands coalesce and the inverse checks after confirmation', async () => {
  const first = Promise.withResolvers<SourcedThread>()
  const calls: string[] = []
  const threads = [thread('one')]
  const settle = () => changeThreads({ threads, write: () => { calls.push('settle'); return first.promise }, read: failed })
  const saved = [settle(), settle()]
  const inverse = changeThreads({ threads, settled: false, read: async () => { calls.push('check'); return thread('one', true) }, write: async () => { calls.push('reopen'); return thread('one') } })
  assert.deepEqual(calls, ['settle'])
  first.resolve(thread('one', true))
  await Promise.all(saved)
  assert.deepEqual(ids((await inverse).confirmed), ['one'])
  assert.deepEqual(calls, ['settle', 'check', 'reopen'])
})

test('earlier failures never join a later selection, retry or inverse', () => {
  const partial = (id: string): Outcome => ({ confirmed: [thread(id, true)], failed: [thread(id + 'failed')], unknown: [] })
  const one = recover({ ...batch, before: EMPTY, outcome: partial('a') })
  const single = recover({ ...batch, before: one, bulk: false, outcome: { confirmed: [], failed: [thread('single')], unknown: [] } })
  const two = recover({ ...batch, before: single, outcome: partial('b') })
  assert.deepEqual(ids(two.batch), ['b'])
  assert.deepEqual(two.failures.filter((item) => item.operation === two.batchId).map((item) => item.thread.id), ['bfailed'])
  const inverse = recover({ ...batch, before: two, settled: false, outcome: { confirmed: [], failed: [thread('b', true)], unknown: [] } })
  assert.deepEqual(inverse.failures.map((item) => item.thread.id), ['b', 'bfailed', 'single', 'afailed'])
  const retryEarlier = recover({ ...batch, before: inverse, retry: one.batchId, outcome: { confirmed: [thread('afailed', true)], failed: [], unknown: [] } })
  assert.deepEqual(ids(retryEarlier.batch), ['afailed'])
})

test('ordinary confirmations overlap, rollback clears optimistic state, bulk recovery is disjoint', () => {
  const save = (before: typeof EMPTY, id: string, bulk = false) => recover({
    ...batch, bulk, before, outcome: { confirmed: [thread(id, true)], failed: [], unknown: [] },
  })
  const two = save(save(EMPTY, 'first'), 'second')
  assert.deepEqual(ids(two.recent), ['second', 'first'])
  const many = save(two, 'third', true)
  assert.deepEqual(ids(many.batch), ['third'])
  assert.deepEqual(ids(many.recent), ['second', 'first'])
  const rollback = recover({ ...batch, bulk: false, before: { ...many, settling: ['x'] },
    outcome: { confirmed: [], failed: [thread('x')], unknown: [] } })
  assert.equal(rollback.settling, undefined)
  assert.deepEqual(ids(rollback.recent), ['second', 'first'])
  assert.equal(rollback.failures[0].thread.id, 'x')
})

test('last archived task survives a lost Reopen, read-only reconciliation and explicit retry', async () => {
  const last = thread('inverse', true)
  const args = { bulk: false, tracked: true, settled: false }
  const threads = [last]
  let writes = 0
  let before = { ...EMPTY, recent: threads } as typeof EMPTY
  const problems = () => before.failures
  const lost = await changeThreads({ threads, settled: false, read: failed, write: () => { writes++; return failed() } })
  before = recover({ ...args, before, outcome: lost })
  assert.equal(problems()[0].unknown, true)
  const retry = problems()[0].operation
  const write = async () => { writes++; return thread(last.id) }
  const checked = await changeThreads({ threads, settled: false, checkOnly: true, read: async () => last, write })
  before = recover({ ...args, before, retry, outcome: checked })
  assert.equal(writes, 1)
  assert.equal(problems()[0].unknown, false)
  assert.equal(problems()[0].settled, false)
  const outcome = await changeThreads({ threads: [problems()[0].thread], settled: false, read: failed, write })
  before = recover({ ...args, before, retry, outcome })
  assert.equal(writes, 2)
  assert.deepEqual(before.failures, [])
  assert.deepEqual(before.recent, [])
})


test('settling running work needs stop, and a stale working mark never blocks it', async () => {
  const busy = { ...thread('busy'), activeWork: true }
  const writes: string[] = []
  const io = { read: async () => busy, write: async ({ id }: Target) => { writes.push(id); return writes.length > 1 ? thread(id, true) : failed() } }
  const writing = new Map()
  assert.deepEqual(ids((await changeThreads({ threads: [busy], ...io, writing })).failed), ['busy'])
  assert.deepEqual(ids((await changeThreads({ threads: [busy], stop: true, ...io, writing })).confirmed), ['busy'])
  assert.equal(running(busy), true)
  assert.equal(running({ ...thread('stale'), progress: { state: 'working' } } as Target), false)
})
