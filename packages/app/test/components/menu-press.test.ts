import { test } from 'node:test'
import assert from 'node:assert/strict'
import { menuPress } from '../../src/components/ui/menu-press.ts'

const down = { pointerType: 'touch', isPrimary: true, pointerId: 1, clientX: 60, clientY: 100 }
const at = (dy: number) => ({ ...down, clientY: down.clientY + dy })

function preventsClick(press: ReturnType<typeof menuPress>, detail = 1) {
  let prevented = false
  press.handlers.onClickCapture({ detail, preventDefault: () => { prevented = true } })
  return prevented
}

test('a slow pan cancels the menu before touchmove, even if it returns to the start', () => {
  const press = menuPress()
  press.handlers.onPointerDownCapture(down)
  for (const dy of [2, 4, 6, 8]) press.handlers.onPointerMoveCapture(at(dy))
  assert.equal(press.dragged(), true)
  press.handlers.onPointerUpCapture(down)
  assert.equal(preventsClick(press), true)
  assert.equal(preventsClick(press, 0), false, 'keyboard and assistive clicks remain available')
})

test('stationary long presses, minor finger jitter and the next tap still work after scrolling', () => {
  const press = menuPress()
  press.handlers.onPointerDownCapture(down)
  press.handlers.onPointerCancelCapture(down)
  assert.equal(press.dragged(), true)
  press.handlers.onPointerDownCapture(down)
  assert.equal(press.dragged(), false)
  press.handlers.onPointerMoveCapture(at(3))
  assert.equal(press.dragged(), false)
  press.handlers.onPointerUpCapture(at(1))
  assert.equal(preventsClick(press), false)
})

test('lifting after a drag does not activate the link or suppress a later keyboard or mouse action', () => {
  const press = menuPress()
  press.handlers.onPointerDownCapture(down)
  press.handlers.onPointerUpCapture(at(-20))
  assert.equal(preventsClick(press), true)
  press.handlers.onKeyDownCapture()
  assert.equal(press.dragged(), false)
  press.handlers.onPointerDownCapture({ ...down, pointerType: 'mouse' })
  press.handlers.onPointerMoveCapture(at(20))
  assert.equal(preventsClick(press), false)
})
