import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Ask } from '@openhut/common/asks/ask.ts'
import { keepOrder, openAfter, replyOf, saidOf, shortReply, takenElsewhere } from '../../../src/features/inbox/model.ts'

const ask = (id: string) => ({ id }) as Ask

test('a reply carries the draft with its edits, and the Undo message leaves it out', () => {
  assert.equal(replyOf({ reply: 'Send this: {draft}', draft: 'Costs $& more', edited: true }), 'Send this: Costs $& more')
  assert.equal(replyOf({ reply: 'Make it shorter.', draft: 'Hi', edited: false }), 'Make it shorter.')
  assert.equal(replyOf({ reply: 'Looks good.', draft: 'Hi Nora', edited: true }), 'Looks good.\n\nHi Nora')
  assert.equal(saidOf({ verb: 'approvals', said: shortReply('Send this to Nora: {draft}') }), 'You: Send this to Nora')
  assert.equal(saidOf({ verb: 'reminders', said: 'tonight' }), 'Back tonight')
  assert.equal(saidOf({ verb: 'declines' }), 'Dismissed')
})

test('cards keep their place, new ones join at the end, and the next one opens', () => {
  const seen = [ask('a'), ask('b')]
  assert.equal(keepOrder({ seen, asks: seen }), seen)
  assert.deepEqual(keepOrder({ seen, asks: [ask('c'), ask('b')] }).map((each) => each.id), ['a', 'b', 'c'])
  const order = ['a', 'b', 'c']
  assert.equal(openAfter({ order, live: new Set(order), open: undefined }), 'a')
  assert.equal(openAfter({ order, live: new Set(['a', 'c']), open: 'b' }), 'c')
  assert.equal(openAfter({ order, live: new Set(['a', 'b']), open: 'c' }), 'a')
  assert.equal(openAfter({ order, live: new Set(order), open: null }), null)
})

test('an ask someone else answered first is told apart from yours', () => {
  const answer = { verb: 'approvals', body: { answer: { reply: 'Merge it. ' } } } as const
  assert.equal(takenElsewhere({ answer, answered: { status: 'done', note: 'Merge it.' } }), false)
  assert.equal(takenElsewhere({ answer, answered: { status: 'done', note: 'Wait.' } }), true)
  assert.equal(takenElsewhere({ answer, answered: { status: 'declined', note: null } }), true)
  assert.equal(takenElsewhere({ answer: { verb: 'reminders', body: {} }, answered: { status: 'open', note: null } }), false)
})
