import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cancelSlide, dragged, slide, TOUCH } from '../../src/lib/media.ts'
import { instantMotion } from '../../src/lib/motion.ts'
import { setNavPosition } from '../../src/lib/nav-spring.ts'

function page(offset = 40) {
  const element = Object.assign(new EventTarget(), {
    style: { transform: '', translate: '', opacity: '', animation: '' },
    offsetWidth: 390,
    offsetHeight: 844,
    isConnected: true,
    hasAttribute: () => false,
    previousElementSibling: null,
  }) as unknown as HTMLElement
  if (offset > 0) setNavPosition({ element, offset, size: 390, axis: 'x' })
  return { element, detach: () => { Object.assign(element, { isConnected: false }) } }
}

function withRaf(run: (step: (ms?: number) => void, flush: () => void) => void) {
  const queue: Array<(now: number) => void> = []
  let now = 0
  const origRaf = globalThis.requestAnimationFrame
  const origCancel = globalThis.cancelAnimationFrame
  const origPerf = globalThis.performance
  Object.assign(globalThis, {
    requestAnimationFrame: (cb: (t: number) => void) => { queue.push(cb); return queue.length },
    cancelAnimationFrame: (id: number) => { queue[id - 1] = () => {} },
    performance: { now: () => now },
  })
  const step = (ms = 16.67) => {
    now += ms
    const batch = queue.splice(0, queue.length)
    for (const cb of batch) cb(now)
  }
  const flush = () => {
    for (let i = 0; i < 80 && queue.length; i++) step(16.67)
  }
  try { run(step, flush) } finally {
    Object.assign(globalThis, { requestAnimationFrame: origRaf, cancelAnimationFrame: origCancel, performance: origPerf })
  }
}

test('repeating Back commits once and only after the spring settles', () => {
  withRaf((step, flush) => {
    const { element } = page()
    const calls: string[] = []
    slide({ element, to: '100% 0', done: () => calls.push('old') })
    slide({ element, to: '100% 0', done: () => calls.push('current') })
    step()
    assert.deepEqual(calls, [])
    flush()
    assert.deepEqual(calls, ['current'])
  })
})

test('reversing or unmounting cancels late navigation', () => {
  withRaf((_step, flush) => {
    const first = page()
    const second = page()
    const third = page()
    const calls: number[] = []
    for (const [i, { element }] of [first, second, third].entries()) slide({ element, to: '100% 0', done: () => calls.push(i) })
    slide({ element: first.element, to: '0 0' })
    second.detach()
    flush()
    assert.deepEqual(calls, [2])
  })
})

test('tapping Back slides out smoothly, while resetting an undragged page stays instant', () => {
  withRaf((step, flush) => {
    const { element } = page(0)
    let done = false
    slide({ element, to: '100% 0', done: () => { done = true } })
    assert.equal(done, false)
    step()
    assert.equal(dragged(element), true)
    flush()
    assert.equal(done, true)
    const reset = page(0)
    let resetDone = false
    slide({ element: reset.element, to: '0 0', done: () => { resetDone = true } })
    assert.equal(resetDone, true)
  })
})

test('touch allows screen slides while reduced motion completes immediately', () => {
  let reduce = false
  let coarse = false
  Object.assign(globalThis, { matchMedia: (query: string) => ({ matches: query === TOUCH ? coarse : reduce }) })
  try {
    withRaf((step) => {
      assert.equal(instantMotion(), false)
      coarse = true
      assert.equal(instantMotion(), true)
      const { element } = page()
      let settled = false
      slide({ element, to: '0 0', done: () => { settled = true } })
      assert.equal(settled, false)
      step()
      reduce = true
      coarse = false
      assert.equal(instantMotion(), true)
      let done = false
      slide({ element, to: '100% 0', done: () => { done = true } })
      assert.equal(done, true)
    })
  } finally {
    Reflect.deleteProperty(globalThis, 'matchMedia')
  }
})

test('drag cancels a pending exit and restores interaction before a stale completion', () => {
  withRaf((step, flush) => {
    const { element } = page()
    const events: string[] = []
    slide({ element, to: '100% 0', done: () => events.push('exit'), onCancel: () => events.push('restore') })
    step()
    cancelSlide(element)
    cancelSlide(element)
    flush()
    assert.deepEqual(events, ['restore'])
  })
})
