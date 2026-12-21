import { test } from 'node:test'
import assert from 'node:assert/strict'
import { backs, dismisses, echoOf, dragFrom, dragMoved, forwardSwipe, isTap, pressHolds, shouldDismissKeyboard, strays, swipeEnd } from '../../src/lib/taps.ts'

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

test('a late echo of the gear tap is caught by the gear, and the Done tap 28pt below keeps its own', () => {
  const sent = [{ x: 364, y: 94, until: 1700 }, { x: 365, y: 122, until: 1790 }]
  assert.equal(echoOf({ sent, x: 364, y: 94, now: 1236 }), 0)
  assert.equal(echoOf({ sent, x: 365, y: 122, now: 1240 }), 1)
  assert.equal(echoOf({ sent: [sent[0]], x: 365, y: 122, now: 1240 }), -1)
  assert.equal(echoOf({ sent, x: 364, y: 94, now: 1800 }), -1)
})

test('a drag the browser never takes over follows the finger from its second move past 10pt, or on lift', () => {
  let drag = dragMoved({ drag: dragFrom({ x: 200, y: 650 }), x: 201, y: 644 })
  assert.equal(drag.pending, 0)
  drag = dragMoved({ drag, x: 200, y: 600 })
  assert.equal(drag.pending, 44)
  assert.equal(strays({ drag, ended: false }), false)
  assert.equal(strays({ drag, ended: true }), true)
  drag = dragMoved({ drag, x: 200, y: 560 })
  assert.equal(drag.pending, 84)
  assert.equal(strays({ drag, ended: false }), true)
})

test('a drag the browser scrolls itself is left alone, one it scrolls on a covered page is not, and a sideways swipe never is', () => {
  const moved = dragMoved({ drag: dragMoved({ drag: dragFrom({ x: 200, y: 650 }), x: 200, y: 600 }), x: 200, y: 550 })
  assert.equal(strays({ drag: { ...moved, taken: true }, ended: true }), false)
  assert.equal(strays({ drag: { ...moved, taken: true, stray: true }, ended: false }), true)
  assert.equal(strays({ drag: { ...moved, native: true, stray: true }, ended: false }), false)
  assert.equal(strays({ drag: dragMoved({ drag: dragFrom({ x: 200, y: 650 }), x: 320, y: 620 }), ended: true }), false)
})

test('a tap on the composer button acts only as the role it was pressed as, and not within 500 ms of a change', () => {
  assert.equal(pressHolds({ pressed: 'send', role: 'send', changedAt: 0, now: 900 }), true)
  assert.equal(pressHolds({ pressed: 'stop', role: 'send', changedAt: 0, now: 900 }), false)
  assert.equal(pressHolds({ pressed: 'send', role: 'send', changedAt: 600, now: 900 }), false)
  assert.equal(pressHolds({ pressed: undefined, role: 'send', changedAt: 0, now: 900 }), false)
})

test('a row swiped left past half its action stays open on the action, else it springs back', () => {
  assert.equal(swipeEnd({ shift: -60, width: 88 }), -88)
  assert.equal(swipeEnd({ shift: -120, width: 88 }), -88)
  assert.equal(swipeEnd({ shift: -30, width: 88 }), 0)
})

test('vertical sheet swipe dismisses past threshold or on a quick downward flick', () => {
  assert.equal(dismisses({ dy: 170, height: 800, speed: 0.1 }), true)
  assert.equal(dismisses({ dy: 40, height: 800, speed: 0.7 }), true)
  assert.equal(dismisses({ dy: 40, height: 800, speed: 0.1 }), false)
})

test('swipe forward from home triggers on a leftward drag or flick', () => {
  assert.equal(forwardSwipe({ dx: -130, width: 390, speed: -0.1 }), true)
  assert.equal(forwardSwipe({ dx: -40, width: 390, speed: -0.8 }), true)
  assert.equal(forwardSwipe({ dx: 60, width: 390, speed: 0.8 }), false)
})

test('keyboard dismiss requires a deliberate downward drag', () => {
  assert.equal(shouldDismissKeyboard({ dy: 10 }), false)
  assert.equal(shouldDismissKeyboard({ dy: 32 }), true)
})
