import { test } from 'node:test'
import assert from 'node:assert/strict'
import { WAITING } from '@openhut/common/threads/thread.ts'
import { pendingStep } from '../../../src/features/threads/wake.ts'

test('a pending turn just says Thinking; a queued one waits; a watched one shows its status', () => {
  assert.equal(pendingStep({ queued: false, watched: false, status: '' }), 'Thinking…')
  assert.equal(pendingStep({ queued: true, watched: false, status: '' }), WAITING)
  assert.equal(pendingStep({ queued: false, watched: true, status: 'Reading' }), 'Reading')
})
