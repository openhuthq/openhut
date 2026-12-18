import { test } from 'node:test'
import assert from 'node:assert/strict'
import { keyboardTracker, STEADY_MS } from '../../src/lib/keyboard.ts'

function fakeRoot() {
  const writes: string[] = []
  const attributes = new Set<string>()
  const timers: { run: () => void; ms: number }[] = []
  const root = {
    style: { setProperty: (name: string, value: string) => { writes.push(`${name}=${value}`) } },
    toggleAttribute: (name: string, force: boolean) => { writes.push(`${force ? '+' : '-'}${name}`); if (force) attributes.add(name); else attributes.delete(name) },
  }
  const move = keyboardTracker({ root, later: (run, ms) => timers.push({ run, ms }) })
  return { move, writes, attributes, timers }
}

test('the same keyboard height again, as iOS sends while typing, changes nothing', () => {
  const { move, writes } = fakeRoot()
  assert.equal(move(336), 'opened')
  const before = writes.length
  assert.equal(move(336), undefined)
  assert.equal(move(336.2), undefined)
  assert.equal(writes.length, before)
  assert.equal(move(0), 'closed')
  assert.equal(move(0), undefined)
})

test('a keyboard that grows (the predictive bar) only moves --kb, and settles without layout transitions', () => {
  const { move, writes, attributes, timers } = fakeRoot()
  move(291)
  assert.deepEqual(writes, ['--kb=291px', '+data-keyboard'])
  assert.equal(timers[0]?.ms, STEADY_MS)
  timers[0]?.run()
  assert.ok(attributes.has('data-keyboard-steady'))
  writes.length = 0
  assert.equal(move(336), 'resized')
  assert.deepEqual(writes, ['--kb=336px'])
})

test('closing drops the steady mark first so the close animates, and a late timer from an earlier open does nothing', () => {
  const { move, writes, attributes, timers } = fakeRoot()
  move(300)
  move(0)
  assert.deepEqual(writes.slice(2), ['-data-keyboard-steady', '--kb=0px', '-data-keyboard'])
  timers[0]?.run()
  assert.ok(!attributes.has('data-keyboard-steady'))
  move(300)
  timers[0]?.run()
  assert.ok(!attributes.has('data-keyboard-steady'))
  timers[1]?.run()
  assert.ok(attributes.has('data-keyboard-steady'))
})
