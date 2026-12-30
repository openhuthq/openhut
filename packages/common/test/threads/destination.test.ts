import assert from 'node:assert/strict'
import { test } from 'node:test'
import { workLine } from '../../src/threads/destination.ts'

const steps = [{ text: 'Find it', done: true }, { text: 'Fix it', done: false }]
const progress = { state: 'working' as const, waitingOn: null, steps, links: [] }
const task = { waiting: false, activeWork: false, status: null, progress }

test('the line under a message says Working only while something runs', () => {
  assert.equal(workLine({ thread: task }), undefined)
  assert.deepEqual(workLine({ thread: { ...task, activeWork: true } }), { state: 'working', text: 'Fix it' })
  assert.deepEqual(workLine({ thread: { ...task, activeWork: true }, step: 'Ran the tests' }), { state: 'working', text: 'Ran the tests' })
  assert.deepEqual(workLine({ thread: { ...task, activeWork: true, progress: null } }), { state: 'working', text: 'Working' })
  assert.equal(workLine({ thread: { ...task, status: 'done', progress: { ...progress, state: 'in_review' } } }), undefined)
})

test('the line says why work waits or stopped', () => {
  const asks = { ...progress, state: 'needs_you' as const, waitingOn: 'Pick a date' }
  assert.deepEqual(workLine({ thread: { ...task, activeWork: true, waiting: true, progress: asks } }), { state: 'needs', text: 'Waiting for you', reason: 'Pick a date' })
  assert.deepEqual(workLine({ thread: { ...task, progress: { ...progress, state: 'blocked', waitingOn: 'Computer unavailable' } } }), { state: 'stopped', text: 'Didn’t finish', reason: 'Computer unavailable' })
  assert.equal(workLine({ thread: { ...task, status: 'failed', progress: null } })?.text, 'Didn’t finish')
  assert.equal(workLine({ thread: { ...task, progress: { ...progress, state: 'blocked' } } })?.text, 'Stopped')
  assert.deepEqual(workLine({ thread: { ...task, status: 'stopped', progress: null } }), { state: 'stopped', text: 'Stopped', reason: undefined })
})

test('stopped work says how far it got', () => {
  assert.equal(workLine({ thread: { ...task, status: 'stopped' } })?.reason, '1 of 2 steps done')
  assert.equal(workLine({ thread: { ...task, status: 'stopped', progress: { ...progress, steps: steps.slice(0, 1) } } })?.reason, undefined)
})

test('only the person who can answer reads Waiting for you', () => {
  const thread = { ...task, waitingFor: 'maya@acme.com', progress: { ...progress, state: 'needs_you' as const, waitingOn: 'Pick a date' } }
  assert.deepEqual(workLine({ thread, nameOf: () => 'Maya' }), { state: 'needs', text: 'Waiting for Maya', reason: 'Pick a date' })
  assert.equal(workLine({ thread })?.text, 'Waiting for an answer')
  assert.equal(workLine({ thread: { ...thread, waitingFor: null } })?.text, 'Waiting for an answer')
  assert.equal(workLine({ thread: { ...thread, waiting: true }, nameOf: () => 'Maya' })?.text, 'Waiting for you')
})

test('a request whose card is in the chat needs no line, unless the line says more', () => {
  const task = { activeWork: false, waiting: true, waitingFor: null, status: null, progress: null } as never as Parameters<typeof workLine>[0]['thread']
  assert.equal(workLine({ thread: task })?.text, 'Waiting for you')
  assert.equal(workLine({ thread: task, carded: true }), undefined)
  assert.equal(workLine({ thread: { ...task, progress: { waitingOn: 'Pick a date' } as never }, carded: true })?.reason, 'Pick a date')
})
