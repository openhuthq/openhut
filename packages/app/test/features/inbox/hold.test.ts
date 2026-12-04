import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import type { Ask } from '@openhut/common/asks/ask.ts'
import { createHold, HOLD_MS, type Held } from '../../../src/features/inbox/hold.ts'

const held = (id: string): Held => ({ ask: { id } as Ask, answer: { id, verb: 'approvals', body: {} }, said: 'You: Merge it.' })
const settle = () => new Promise((done) => setImmediate(done))

test('an answer is sent only after the hold, and Undo in time sends nothing', () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  const hold = createHold()
  const sent: string[] = []
  const send = async ({ ask }: Held) => sent.push(ask.id)
  hold.hold({ held: held('a'), send })
  mock.timers.tick(HOLD_MS - 1)
  hold.undo()
  mock.timers.tick(HOLD_MS)
  assert.deepEqual(sent, [])
  assert.deepEqual(hold.read().away, [])
  hold.hold({ held: held('a'), send })
  mock.timers.tick(HOLD_MS)
  assert.deepEqual(sent, ['a'])
  mock.timers.reset()
})

test('a second answer sends the first at once, and a refused one comes back with its error', async () => {
  const hold = createHold()
  const sent: string[] = []
  hold.hold({ held: held('a'), send: async ({ ask }) => { sent.push(ask.id); throw new Error('That key didn’t work.') } })
  hold.hold({ held: held('b'), send: async ({ ask }) => sent.push(ask.id) })
  assert.deepEqual(sent, ['a'])
  await settle()
  assert.deepEqual(hold.read().away, ['b'])
  assert.deepEqual(hold.read().errors, { a: 'That key didn’t work.' })
  hold.flush()
  await settle()
  assert.deepEqual(sent, ['a', 'b'])
  assert.deepEqual(hold.read().away, [])
})
