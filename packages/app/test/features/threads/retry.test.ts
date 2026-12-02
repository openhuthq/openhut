import { test } from 'node:test'
import assert from 'node:assert/strict'
import { failedReply, retryOf } from '../../../src/features/threads/retry.ts'

const ask = { id: 'm1', role: 'user' }
const chief = { id: 'm2', role: 'assistant', metadata: { failed: true } }
const ops = { id: 'm3', role: 'assistant', metadata: { failed: true, agentId: 'ag_ops' } }

test('retrying Ops when Chief failed first runs Ops, and Chief keeps its error and its Retry', () => {
  const retry = retryOf({ messages: [ask, chief, ops], messageId: 'm3', lead: 'ag_chief' })
  assert.equal(retry.agentId, 'ag_ops')
  assert.deepEqual(retry.kept, [])
  assert.ok(failedReply(chief))
})

test('then retrying Chief runs Chief and keeps Ops below the pending reply, still retryable', () => {
  const retry = retryOf({ messages: [ask, chief, ops], messageId: 'm2', lead: 'ag_chief' })
  assert.equal(retry.agentId, 'ag_chief')
  assert.deepEqual(retry.kept.map((each) => each.id), ['m3'])
  assert.ok(retry.kept.every(failedReply))
})
