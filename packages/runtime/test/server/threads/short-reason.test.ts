import { test } from 'node:test'
import assert from 'node:assert/strict'
import { shortReason } from '../../../src/server/threads/thread-service.ts'

test('a model error shows one short sentence, without the HTTP code or instructions meant for the agent', () => {
  assert.equal(shortReason('HTTP 500: Upstream broke. Tell the person to wait, then stop.'), 'Upstream broke.')
  assert.equal(shortReason('overloaded'), 'overloaded')
  assert.ok(shortReason('x'.repeat(400)).length <= 140)
})
