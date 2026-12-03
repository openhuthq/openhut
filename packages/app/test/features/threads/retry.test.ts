import { test } from 'node:test'
import assert from 'node:assert/strict'
import { retryableReply } from '../../../src/features/threads/retry.ts'

test('only an assistant reply marked failed is a failed reply', () => {
  assert.equal(retryableReply({ id: 'm2', role: 'assistant', metadata: { failed: true } }), true)
  assert.equal(retryableReply({ id: 'm3', role: 'assistant', metadata: {} }), false)
  assert.equal(retryableReply({ id: 'm1', role: 'user', metadata: { failed: true } }), false)
})

test('a stopped reply can be retried like a failed one', () => {
  assert.equal(retryableReply({ id: 'm4', role: 'assistant', metadata: { stopped: true } }), true)
})
