import { test } from 'node:test'
import assert from 'node:assert/strict'

const SECOND = 60

test('only a face at work asks for frames, all faces share one, and nothing runs when no bot works or with reduced motion', async () => {
  const frames: ((now: number) => void)[] = []
  const reduced = { matches: false, addEventListener: () => undefined }
  const pen: object = new Proxy({}, { get: () => () => pen, set: () => true })
  const canvas = () => ({ getContext: () => pen, setAttribute: () => undefined, remove: () => undefined, style: {} })
  Object.assign(globalThis, {
    document: { createElement: canvas, documentElement: { addEventListener: () => undefined } },
    matchMedia: () => reduced, addEventListener: () => undefined, devicePixelRatio: 1, Path2D: class { constructor() { return pen } },
    IntersectionObserver: class { observe() { return undefined } unobserve() { return undefined } },
    requestAnimationFrame: (run: (now: number) => void) => frames.push(run),
  })
  const { mount } = await import('@openhut/common/brand/avatars.js')
  const row = { matches: () => false, addEventListener: () => undefined, removeEventListener: () => undefined }
  const host = () => ({ closest: () => row, style: {}, append: () => undefined }) as unknown as HTMLElement
  let now = performance.now()
  const asked = () => {
    let count = 0
    for (let at = 0; at < SECOND; at++) {
      assert.ok(frames.length <= 1, 'every face shares one frame')
      const run = frames.shift()
      if (!run) break
      count++
      run(now += 1000 / SECOND)
    }
    return count
  }
  const faces = Array.from({ length: 30 }, () => mount(host(), { head: 'pip', size: 32, follow: false, still: true, state: 'idle' }))
  asked()
  assert.equal(asked(), 0)
  faces.push(mount(host(), { head: 'mimo', size: 32, follow: true, still: false, state: 'working' }))
  assert.equal(asked(), SECOND)
  reduced.matches = true
  asked()
  assert.equal(asked(), 0)
  faces.forEach((face) => face.destroy())
})
