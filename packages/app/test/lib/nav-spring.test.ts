import assert from 'node:assert/strict'
import { test } from 'node:test'
import { animateNav, cancelNav, navOffset, PARALLAX_RATIO, recentSpeed, setNavPosition, stepSpring } from '../../src/lib/nav-spring.ts'

function fakeNode({ attrs = [], classes = [], prev = null }: { attrs?: string[]; classes?: string[]; prev?: unknown } = {}) {
  const attrSet = new Set(attrs)
  const classSet = new Set(classes)
  return {
    style: { transform: '', opacity: '', animation: '' },
    offsetWidth: 390,
    offsetHeight: 844,
    isConnected: true,
    previousElementSibling: prev,
    hasAttribute: (name: string) => attrSet.has(name),
    classList: { contains: (name: string) => classSet.has(name) },
  }
}

test('critically damped spring converges monotonically from 390 to 0 and 0 to 390 with zero overshoot', () => {
  let pos = 390
  let vel = 0
  let frames = 0
  while (frames < 120) {
    const next = stepSpring({ pos, vel, target: 0, dt: 1 / 60 })
    assert.ok(next.pos <= pos + 0.01, `push-in moved backwards: ${next.pos} > ${pos}`)
    assert.ok(next.pos >= -0.5, `push-in overshot below 0: ${next.pos}`)
    pos = next.pos
    vel = next.vel
    frames += 1
    if (next.settled) break
  }
  assert.equal(pos, 0)
  assert.ok(frames >= 10 && frames <= 40, `expected ~250-450ms settle at 60fps, got ${frames} frames`)

  pos = 0
  vel = 0
  frames = 0
  while (frames < 120) {
    const next = stepSpring({ pos, vel, target: 390, dt: 1 / 60 })
    assert.ok(next.pos >= pos - 0.01, `pop-out moved backwards: ${next.pos} < ${pos}`)
    assert.ok(next.pos <= 390.5, `pop-out overshot above 390: ${next.pos}`)
    pos = next.pos
    vel = next.vel
    frames += 1
    if (next.settled) break
  }
  assert.equal(pos, 390)
  assert.ok(frames >= 10 && frames <= 40, `expected ~250-450ms settle at 60fps, got ${frames} frames`)
})

test('high release velocity settles noticeably faster than zero velocity', () => {
  const framesToSettle = (velocity: number) => {
    let pos = 160
    let vel = velocity
    for (let i = 1; i <= 120; i++) {
      const next = stepSpring({ pos, vel, target: 390, dt: 1 / 60 })
      pos = next.pos
      vel = next.vel
      if (next.settled) return i
    }
    return 120
  }
  const slow = framesToSettle(0)
  const fast = framesToSettle(2200)
  assert.ok(fast < slow, `fast flick (${fast}f) should beat zero-velocity release (${slow}f)`)
})

test('recentSpeed smooths over trailing 80ms so iOS 120Hz zero-delta tail frames never kill flick speed', () => {
  const speed = recentSpeed([
    { pos: 0, at: 100 },
    { pos: 40, at: 120 },
    { pos: 90, at: 140 },
    { pos: 140, at: 160 },
    { pos: 140, at: 168 },
  ])
  assert.ok(speed > 1.5, `expected preserved flick speed > 1.5 px/ms, got ${speed}`)
})

test('animateNav locks page, under parallax, and scrim opacity in the same frame and supports mid-flight catch', () => {
  const frames: Array<(now: number) => void> = []
  let now = 0
  const origRaf = globalThis.requestAnimationFrame
  const origCancel = globalThis.cancelAnimationFrame
  const origPerf = globalThis.performance
  const origDoc = globalThis.document
  const under = fakeNode({ classes: ['push-under'] })
  const scrim = fakeNode({ attrs: ['data-nav-scrim'], prev: under })
  const page = fakeNode({ attrs: ['data-slide', 'data-push'], prev: scrim })
  Object.assign(globalThis, {
    HTMLElement: Object,
    requestAnimationFrame: (cb: (t: number) => void) => { frames.push(cb); return frames.length },
    cancelAnimationFrame: (id: number) => { frames[id - 1] = () => {} },
    performance: { now: () => now },
    document: { documentElement: { dataset: { theme: 'dark' } }, querySelector: () => null, querySelectorAll: () => [] },
  })
  try {
    let completed = 0
    let canceled = 0
    animateNav({ element: page as unknown as HTMLElement, from: 0, to: 390, velocity: 1200, size: 390, done: () => { completed += 1 }, onCancel: () => { canceled += 1 } })
    now += 16.67
    frames.shift()?.(now)
    const mid = navOffset(page as unknown as HTMLElement)
    assert.ok(mid > 15 && mid < 390, `page should advance mid-flight (got ${mid})`)
    const expectedUnder = -PARALLAX_RATIO * (1 - mid / 390) * 390
    assert.equal(under.style.transform, `translate3d(${expectedUnder.toFixed(2)}px, 0, 0)`)
    assert.ok(parseFloat(scrim.style.opacity) > 0 && parseFloat(scrim.style.opacity) < 0.14)

    // Catch mid-flight with finger drag
    setNavPosition({ element: page as unknown as HTMLElement, offset: mid + 20, size: 390, axis: 'x' })
    assert.equal(canceled, 1)
    assert.equal(completed, 0)
    assert.equal(navOffset(page as unknown as HTMLElement), mid + 20)

    // Release and run to settle
    animateNav({ element: page as unknown as HTMLElement, to: 390, velocity: 1800, size: 390, done: () => { completed += 1 } })
    for (let i = 0; i < 60 && frames.length; i++) {
      now += 16.67
      frames.shift()?.(now)
    }
    assert.equal(completed, 1)
    assert.equal(under.style.transform, '')
    assert.equal(scrim.style.opacity, '0')
    cancelNav(page as unknown as HTMLElement)
  } finally {
    Object.assign(globalThis, { requestAnimationFrame: origRaf, cancelAnimationFrame: origCancel, performance: origPerf, document: origDoc })
  }
})
