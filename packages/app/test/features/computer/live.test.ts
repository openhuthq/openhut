import { test } from 'node:test'
import assert from 'node:assert/strict'
import { holdOf, isPaste } from '../../../src/features/computer/live.ts'

test('the hold is this window\'s when the runtime says so, and an older runtime without mine means the window that asked', () => {
  assert.deepEqual(holdOf({ type: 'hold', held: true, mine: true }), { held: true, mine: true })
  assert.deepEqual(holdOf({ type: 'hold', held: true, mine: false }), { held: true, mine: false })
  assert.deepEqual(holdOf({ type: 'hold', held: true }), { held: true, mine: true })
  assert.deepEqual(holdOf({ type: 'hold', held: false }), { held: false, mine: false })
})

test('Cmd+V and Ctrl+V paste, a plain v types', () => {
  assert.equal(isPaste({ key: 'v', metaKey: true, ctrlKey: false }), true)
  assert.equal(isPaste({ key: 'V', metaKey: false, ctrlKey: true }), true)
  assert.equal(isPaste({ key: 'v', metaKey: false, ctrlKey: false }), false)
})
