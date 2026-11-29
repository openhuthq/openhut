import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EASE_OUT, motionMs } from '../../src/lib/motion.ts'

test('the split pane opens in 200 ms and closes in 150 ms on an ease-out curve, and not at all with reduced motion', () => {
  assert.equal(motionMs({ phase: 'open', reduced: false }), 200)
  assert.equal(motionMs({ phase: 'close', reduced: false }), 150)
  assert.equal(motionMs({ phase: 'open', reduced: true }), 0)
  assert.equal(motionMs({ phase: 'close', reduced: true }), 0)
  assert.equal(EASE_OUT, 'cubic-bezier(0.2, 0, 0, 1)')
})
