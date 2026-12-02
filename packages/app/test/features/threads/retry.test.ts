import { test } from 'node:test'
import assert from 'node:assert/strict'
import { failedReply } from '../../../src/features/threads/retry.ts'

test('only an assistant reply marked failed is a failed reply', () => {
  assert.equal(failedReply({ id: 'm2', role: 'assistant', metadata: { failed: true } }), true)
  assert.equal(failedReply({ id: 'm3', role: 'assistant', metadata: {} }), false)
  assert.equal(failedReply({ id: 'm1', role: 'user', metadata: { failed: true } }), false)
})
