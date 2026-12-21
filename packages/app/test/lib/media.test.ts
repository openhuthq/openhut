import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cancelSlide, slide, TOUCH } from '../../src/lib/media.ts'
import { instantMotion } from '../../src/lib/motion.ts'

function page(translate = '40px 0') {
  const element = Object.assign(new EventTarget(), { style: { transition: '', translate }, isConnected: true })
  const end = (propertyName: string) => element.dispatchEvent(Object.assign(new Event('transitionend'), { propertyName }))
  return { element: element as unknown as HTMLElement, end, detach: () => { element.isConnected = false } }
}

test('repeating Back commits once and only after the page translation', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { element, end } = page()
  const calls: string[] = []
  slide({ element, to: '100% 0', done: () => calls.push('old') })
  slide({ element, to: '100% 0', done: () => calls.push('current') })
  end('height')
  assert.deepEqual(calls, [])
  end('translate')
  assert.deepEqual(calls, ['current'])
  t.mock.timers.tick(1000)
  assert.deepEqual(calls, ['current'])
})

test('reversing or unmounting cancels late navigation, a missing event still finishes', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const first = page()
  const second = page()
  const third = page()
  const calls: number[] = []
  for (const [i, { element }] of [first, second, third].entries()) slide({ element, to: '100% 0', done: () => calls.push(i) })
  slide({ element: first.element, to: '0 0' })
  second.detach()
  t.mock.timers.tick(1000)
  assert.deepEqual(calls, [2])
})

test('tapping Back slides out smoothly, while resetting an undragged page stays instant', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { element, end } = page('')
  let done = false
  slide({ element, to: '100% 0', done: () => { done = true } })
  assert.equal(done, false)
  assert.match(element.style.transition, /translate 280ms var\(--ease-nav\)/)
  end('translate')
  assert.equal(done, true)
  const reset = page('')
  slide({ element: reset.element, to: '0 0' })
  assert.equal(reset.element.style.transition, 'none')
})

test('touch allows screen slides while reduced motion completes immediately', () => {
  let reduce = false
  let coarse = false
  Object.assign(globalThis, { matchMedia: (query: string) => ({ matches: query === TOUCH ? coarse : reduce }) })
  try {
    assert.equal(instantMotion(), false)
    coarse = true
    assert.equal(instantMotion(), true)
    const { element } = page()
    slide({ element, to: '0 0' })
    assert.match(element.style.transition, /translate 280ms var\(--ease-nav\)/)
    reduce = true
    coarse = false
    assert.equal(instantMotion(), true)
    let done = false
    slide({ element, to: '100% 0', done: () => { done = true } })
    assert.equal(done, true)
    assert.equal(element.style.transition, 'none')
  } finally {
    Reflect.deleteProperty(globalThis, 'matchMedia')
  }
})

test('drag cancels a pending exit and restores interaction before a stale completion', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { element, end } = page()
  const events: string[] = []
  slide({ element, to: '100% 0', done: () => events.push('exit'), onCancel: () => events.push('restore') })
  t.mock.timers.tick(100)
  cancelSlide(element)
  cancelSlide(element)
  end('translate')
  t.mock.timers.tick(1000)
  assert.deepEqual(events, ['restore'])
})
