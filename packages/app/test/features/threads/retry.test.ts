import { test } from 'node:test'
import assert from 'node:assert/strict'
import { failedReply, retryOf, withSaved } from '../../../src/features/threads/retry.ts'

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

test('retrying Ops with a stopped Chief below shows Chief once, after the pending Ops row', () => {
  const stoppedChief = { id: 'm4', role: 'assistant', metadata: {} }
  const retry = retryOf({ messages: [ask, ops, stoppedChief], messageId: 'm3', lead: 'ag_chief' })
  const live = [ask, { id: 'm5', role: 'assistant', metadata: { agentId: 'ag_ops' } }]
  const shown = withSaved({ live, stored: [ask, stoppedChief], streaming: true, kept: retry.kept })
  assert.deepEqual([...shown.all, ...retry.kept].map((each) => each.id), ['m1', 'm5', 'm4'])
})

test('a reply saved while another agent streams shows above the streaming one, once', () => {
  const stoppedOps = { id: 'm6', role: 'assistant', metadata: { agentId: 'ag_ops' } }
  const streamingChief = { id: 'm7', role: 'assistant', metadata: {} }
  const shown = withSaved({ live: [ask, streamingChief], stored: [ask, stoppedOps], streaming: true, kept: [] })
  assert.deepEqual(shown.all.map((each) => each.id), ['m1', 'm6', 'm7'])
  assert.deepEqual(withSaved({ live: [ask, streamingChief], stored: [ask, stoppedOps], streaming: false, kept: [] }).all.map((each) => each.id), ['m1', 'm7'])
})
