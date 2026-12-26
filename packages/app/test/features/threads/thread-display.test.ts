import { test } from 'node:test'
import assert from 'node:assert/strict'
import { messageSource } from '../../../src/features/threads/message-source.ts'
import { continuesReply } from '../../../src/features/threads/rows.ts'

test('MCP clients, routines and webhooks have distinct source labels', () => {
  assert.deepEqual(messageSource({ via: 'Routine', client: 'client_1' }), { kind: 'MCP', name: 'Routine' })
  assert.deepEqual(messageSource({ via: 'Routine · Check invoices' }), { kind: 'Routine', name: 'Check invoices' })
  assert.deepEqual(messageSource(undefined, { platform: 'webhook', label: 'Stripe', url: 'https://example.org' }),
    { kind: 'Webhook', name: 'Stripe', url: 'https://example.org' })
  assert.equal(messageSource({}), undefined)
})

test('only adjacent replies by the same speaker within ten minutes share a heading', () => {
  const reply = (ms: number, metadata = {}) => ({ role: 'assistant', id: 'msg_' + ms.toString(36).padStart(9, '0'), metadata })
  const previous = { kind: 'message' as const, message: reply(0), live: false }
  assert.ok(continuesReply(previous, reply(60_000), 'ops'))
  assert.ok(!continuesReply(previous, reply(601_000), 'ops'))
  assert.ok(!continuesReply(previous, reply(100, { agentId: 'growth' }), 'ops'))
  assert.ok(!continuesReply(previous, reply(100, { coder: 'claude' }), 'ops'))
  assert.ok(!continuesReply(previous, { ...reply(100), role: 'user' }, 'ops'))
})
