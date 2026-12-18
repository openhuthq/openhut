import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import type { Ask } from '@openhut/common/asks/ask.ts'
import { createHold, HOLD_MS, SETTLE_MS, type Held } from '../../src/lib/hold.ts'

const held = (id: string): Held => ({ ask: { id } as Ask, answer: { id, verb: 'approvals', body: {} }, said: 'You: Merge it.' })

test.beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'Date'] }))
test.afterEach(() => mock.timers.reset())

function started() {
  const hold = createHold()
  const sent: string[] = []
  return { hold, sent, send: async ({ ask }: Held) => sent.push(ask.id) }
}

test('an answer is sent only after the hold, and Undo in time sends nothing', () => {
  const { hold, sent, send } = started()
  hold.hold({ held: held('a'), send })
  mock.timers.tick(HOLD_MS - 1)
  hold.undo()
  mock.timers.tick(HOLD_MS)
  assert.deepEqual([sent, hold.read().away], [[], []])
  hold.hold({ held: held('a'), send })
  mock.timers.tick(HOLD_MS)
  assert.deepEqual(sent, ['a'])
})

test('the second click of a double-click never answers the next card', () => {
  const { hold, sent, send } = started()
  hold.hold({ held: held('a'), send })
  assert.equal(hold.settling(), true)
  hold.hold({ held: held('b'), send })
  assert.deepEqual([hold.read().held?.ask.id, hold.read().away, sent], ['a', ['a'], []])
  mock.timers.tick(SETTLE_MS)
  assert.equal(hold.settling(), false)
  hold.hold({ held: held('b'), send })
  assert.deepEqual([hold.read().held?.ask.id, sent], ['b', ['a']])
})

test('a refused answer comes back with its error, and flush waits for every answer on its way', async () => {
  const { hold, sent, send } = started()
  hold.hold({ held: held('a'), send: async () => { throw new Error('That key didn’t work.') } })
  mock.timers.tick(SETTLE_MS)
  hold.hold({ held: held('b'), send })
  await hold.flush()
  assert.deepEqual([sent, hold.read().away, hold.read().errors], [['b'], [], { a: 'That key didn’t work.' }])
})
