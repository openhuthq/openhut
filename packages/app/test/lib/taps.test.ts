import { test } from 'node:test'
import assert from 'node:assert/strict'
import { backs, isTap } from '../../src/lib/taps.ts'

test('an edge swipe goes back past 30% of the width, or on a quick flick', () => {
  assert.equal(backs({ dx: 130, width: 400, speed: 0.1 }), true)
  assert.equal(backs({ dx: 60, width: 400, speed: 0.8 }), true)
  assert.equal(backs({ dx: 60, width: 400, speed: 0.2 }), false)
  assert.equal(backs({ dx: 10, width: 400, speed: 2 }), false)
})

test('a tap is a short press that stays in place', () => {
  assert.equal(isTap({ down: { x: 10, y: 10, at: 0 }, up: { x: 14, y: 12, at: 120 } }), true)
  assert.equal(isTap({ down: { x: 10, y: 10, at: 0 }, up: { x: 10, y: 40, at: 120 } }), false)
  assert.equal(isTap({ down: { x: 10, y: 10, at: 0 }, up: { x: 10, y: 10, at: 700 } }), false)
})
