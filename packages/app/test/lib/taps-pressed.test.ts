import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pressedTogether } from '../../src/lib/taps.ts'

const box = (inside: unknown[] = []) => { const self = { contains: (other: unknown) => other === self || inside.includes(other) }; return self }

test('an Undo click counts only when the press started on that same button', () => {
  const label = box()
  const undo = box([label])
  const tasks = box()
  assert.equal(pressedTogether({ down: undo, up: undo }), true)
  assert.equal(pressedTogether({ down: label, up: undo }), true)
  assert.equal(pressedTogether({ down: tasks, up: undo }), false)
  assert.equal(pressedTogether({ down: null, up: undo }), false)
})
