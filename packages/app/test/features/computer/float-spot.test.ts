import { test } from 'node:test'
import assert from 'node:assert/strict'
import { floatSpot } from '../../../src/features/computer/float-spot.ts'

test('the floating browser follows the pointer and stops at the edges of the chat', () => {
  const from = { right: 0, bottom: 0 }
  const space = { width: 500, height: 300 }
  assert.deepEqual(floatSpot({ from, by: { x: -120, y: -80 }, space }), { right: 120, bottom: 80 })
  assert.deepEqual(floatSpot({ from, by: { x: 90, y: 40 }, space }), { right: 0, bottom: 0 })
  assert.deepEqual(floatSpot({ from, by: { x: -900, y: -900 }, space }), { right: 500, bottom: 300 })
  assert.deepEqual(floatSpot({ from, by: { x: -50, y: -50 }, space: { width: -20, height: -20 } }), { right: 0, bottom: 0 })
})
