import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pendingAgents } from '../../../src/features/threads/pending.ts'

const ask = { role: 'user', metadata: { to: ['ag_chief', 'ag_ops'] } }

test('every agent the last message asked waits on its own row until it replies, the lead included', () => {
  assert.deepEqual(pendingAgents({ messages: [ask], lead: 'ag_chief' }), ['ag_chief', 'ag_ops'])
  assert.deepEqual(pendingAgents({ messages: [ask, { role: 'assistant', metadata: { agentId: 'ag_ops' } }], lead: 'ag_chief' }), ['ag_chief'])
  assert.deepEqual(pendingAgents({ messages: [ask, { role: 'assistant', metadata: {} }], lead: 'ag_chief' }), ['ag_ops'])
  assert.deepEqual(pendingAgents({ messages: [{ role: 'user', metadata: {} }], lead: 'ag_chief' }), ['ag_chief'])
})
