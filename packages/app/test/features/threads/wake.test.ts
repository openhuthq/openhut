import { test } from 'node:test'
import assert from 'node:assert/strict'
import { WAITING } from '@openhut/common/threads/thread.ts'
import { pendingStep, STARTING_MACHINE, wakeTimer } from '../../../src/features/threads/wake.ts'

test('a turn on a sleeping agent says Starting machine; a queued one waits; a watched one shows its status', () => {
  assert.equal(pendingStep({ queued: false, watched: false, status: '', waking: true, name: 'Ops' }), STARTING_MACHINE)
  assert.equal(pendingStep({ queued: false, watched: false, status: '', waking: false, name: 'Ops' }), 'Starting Ops…')
  assert.equal(pendingStep({ queued: true, watched: false, status: '', waking: true, name: 'Ops' }), WAITING)
  assert.equal(pendingStep({ queued: false, watched: true, status: 'Reading', waking: true, name: 'Ops' }), 'Reading')
})

test('the reply after a wake keeps how long the machine took, and the next turn without a wake drops it', () => {
  const wakes = wakeTimer()
  wakes.pending({ agentId: 'ops', waking: true, at: 1_000 })
  wakes.pending({ agentId: 'ops', waking: true, at: 3_000 })
  wakes.replied({ agentId: 'ops', at: 5_200 })
  assert.equal(wakes.took('ops'), 4)
  wakes.replied({ agentId: 'ops', at: 9_000 })
  assert.equal(wakes.took('ops'), 4)
  wakes.pending({ agentId: 'ops', waking: false, at: 10_000 })
  assert.equal(wakes.took('ops'), undefined)
})

test('an awake agent never gets the line', () => {
  const wakes = wakeTimer()
  wakes.pending({ agentId: 'ops', waking: false, at: 0 })
  wakes.replied({ agentId: 'ops', at: 2_000 })
  assert.equal(wakes.took('ops'), undefined)
})
