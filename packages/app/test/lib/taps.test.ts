import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pressHolds } from '../../src/lib/taps.ts'

test('a tap on the composer button acts only as the role it was pressed as, and not within 500 ms of a change', () => {
  assert.equal(pressHolds({ pressed: 'send', role: 'send', changedAt: 0, now: 900 }), true)
  assert.equal(pressHolds({ pressed: 'stop', role: 'send', changedAt: 0, now: 900 }), false)
  assert.equal(pressHolds({ pressed: 'send', role: 'send', changedAt: 600, now: 900 }), false)
  assert.equal(pressHolds({ pressed: undefined, role: 'send', changedAt: 0, now: 900 }), false)
})
