import { test } from 'node:test'
import assert from 'node:assert/strict'
import { WAITING } from '@openhut/common/threads/thread.ts'
import { pendingStep, WAKING_UP } from '../../../src/features/threads/wake.ts'

test('a turn on a sleeping agent says it is waking up; a queued one waits; a watched one shows its status', () => {
  assert.equal(pendingStep({ queued: false, watched: false, status: '', waking: true, name: 'Ops' }), WAKING_UP)
  assert.equal(pendingStep({ queued: false, watched: false, status: '', waking: false, name: 'Ops' }), 'Starting Ops…')
  assert.equal(pendingStep({ queued: true, watched: false, status: '', waking: true, name: 'Ops' }), WAITING)
  assert.equal(pendingStep({ queued: false, watched: true, status: 'Reading', waking: true, name: 'Ops' }), 'Reading')
})
