import { test } from 'node:test'
import assert from 'node:assert/strict'
import { backs, blocks, isTap, opened, settling } from '../../src/lib/taps.ts'

const motion = ({ playState = 'running', endTime = 300, frames = [{ transform: 'translateY(100%)' }] }: { playState?: string; endTime?: number; frames?: object[] } = {}) =>
  ({ playState, effect: { getComputedTiming: () => ({ endTime }), getKeyframes: () => frames } })

test('a tap is a short press that stays in place', () => {
  assert.equal(isTap({ down: { x: 10, y: 10, at: 0 }, up: { x: 14, y: 12, at: 120 } }), true)
  assert.equal(isTap({ down: undefined, up: { x: 10, y: 10, at: 0 } }), false)
  assert.equal(isTap({ down: { x: 10, y: 10, at: 0 }, up: { x: 10, y: 40, at: 120 } }), false)
  assert.equal(isTap({ down: { x: 10, y: 10, at: 0 }, up: { x: 10, y: 10, at: 700 } }), false)
})

test('only a sheet or menu still sliding holds a tap, not colour changes or endless loops', () => {
  const slide = motion()
  assert.deepEqual(settling([slide, motion({ frames: [{ backgroundColor: 'red' }] }), motion({ endTime: Infinity }), motion({ playState: 'finished' })]), [slide])
  assert.deepEqual(settling([motion({ frames: [{ translate: '6% 0' }] })]).length, 1)
})

test('while a tap is held, the browser’s own events are dropped so it lands once, after the slide', () => {
  assert.equal(blocks({ trusted: true, held: true, type: 'mousedown', stale: false, repeat: false }), true)
  assert.equal(blocks({ trusted: false, held: true, type: 'click', stale: false, repeat: false }), false)
  assert.equal(blocks({ trusted: true, held: false, type: 'click', stale: false, repeat: false }), false)
  assert.equal(blocks({ trusted: true, held: false, type: 'click', stale: false, repeat: true }), true)
  assert.equal(blocks({ trusted: false, held: false, type: 'click', stale: true, repeat: false }), true)
  assert.equal(blocks({ trusted: false, held: false, type: 'mousedown', stale: true, repeat: false }), false)
})

test('a held tap is dropped when a sheet or menu opened while it waited, so it never lands on the wrong surface', () => {
  assert.equal(opened({ before: 0, after: 1 }), true)
  assert.equal(opened({ before: 1, after: 1 }), false)
  assert.equal(opened({ before: 1, after: 0 }), false)
})

test('an edge swipe goes back past 30% of the width, or on a quick flick', () => {
  assert.equal(backs({ dx: 130, width: 400, speed: 0.1 }), true)
  assert.equal(backs({ dx: 60, width: 400, speed: 0.8 }), true)
  assert.equal(backs({ dx: 60, width: 400, speed: 0.2 }), false)
  assert.equal(backs({ dx: 10, width: 400, speed: 2 }), false)
})
