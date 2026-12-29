import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fitViewport } from '../../src/components/ui/fit-viewport.ts'

test('a phone viewer uses the latest visible height once, including pan, rotation, zoom and dismissal', () => {
  let paint: (() => void) | undefined
  const layout = Object.assign(new EventTarget(), { clientHeight: 796 })
  const visual = Object.assign(new EventTarget(), { height: 796, offsetTop: 0, scale: 1 })
  const style = { height: '', top: '', removeProperty(key: 'height' | 'top') { this[key] = '' } }
  let keyboard = false
  const element = { style, toggleAttribute: (_: string, on: boolean) => { keyboard = on }, removeAttribute: () => { keyboard = false } }
  Object.assign(globalThis, {
    window: layout,
    document: { documentElement: layout },
    requestAnimationFrame(fn: () => void) { assert.equal(paint, undefined); paint = fn; return 1 },
    cancelAnimationFrame() { paint = undefined },
  })
  const flush = () => {
    const fn = paint
    paint = undefined
    assert.ok(fn)
    fn()
    return [style.height, style.top, keyboard]
  }
  const resize = (height: number, offsetTop = 0, scale = 1) => {
    Object.assign(visual, { height, offsetTop, scale })
    visual.dispatchEvent(new Event('resize'))
  }
  const stop = fitViewport(element as unknown as HTMLElement, visual as VisualViewport)
  resize(525)
  resize(796)
  resize(410, 23)
  visual.dispatchEvent(new Event('scroll'))
  assert.deepEqual(flush(), ['410px', '23px', true])
  resize(328, 70, 1.25)
  assert.deepEqual(flush(), ['410px', '', true])
  resize(398, 12, 2)
  assert.deepEqual(flush(), ['', '', false])
  layout.clientHeight = 330
  layout.dispatchEvent(new Event('resize'))
  resize(140, 400)
  assert.deepEqual(flush(), ['140px', '190px', true])
  layout.clientHeight = 140
  layout.dispatchEvent(new Event('resize'))
  assert.deepEqual(flush(), ['', '', false])
  resize(80)
  flush()
  resize(90)
  stop()
  resize(140)
  layout.dispatchEvent(new Event('resize'))
  assert.equal(paint, undefined)
  assert.deepEqual([style.height, style.top, keyboard], ['', '', false])
})
