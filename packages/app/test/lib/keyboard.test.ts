import { test } from 'node:test'
import assert from 'node:assert/strict'
import { keyboardTracker } from '../../src/lib/keyboard.ts'

function fakeRoot() {
  const writes: string[] = []
  const move = keyboardTracker({
    style: { setProperty: (name: string, value: string) => { writes.push(`${name}=${value}`) } },
    toggleAttribute: (name: string, force: boolean) => { writes.push(`${force ? '+' : '-'}${name}`) },
  })
  return { move, writes }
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

test('a keyboard that grows (the predictive bar) only moves --kb, and closing clears it', () => {
  const { move, writes } = fakeRoot()
  move(291)
  assert.deepEqual(writes, ['--kb=291px', '+data-keyboard'])
  writes.length = 0
  assert.equal(move(336), 'resized')
  assert.deepEqual(writes, ['--kb=336px'])
  writes.length = 0
  assert.equal(move(0), 'closed')
  assert.deepEqual(writes, ['--kb=0px', '-data-keyboard'])
})
