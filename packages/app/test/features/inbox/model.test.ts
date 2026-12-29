import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Ask } from '@openhut/common/asks/ask.ts'
import { cardOf, hinted, keepOrder, lacksDraft, onReturn, openAfter, placesDraft, refuses, replyOf, saidOf, shortReply, tooLate } from '../../../src/features/inbox/model.ts'

const ask = (id: string) => ({ id }) as Ask

test('a reply carries the draft with its edits, and the Undo message leaves it out', () => {
  assert.equal(replyOf({ reply: 'Send this: {draft}', draft: 'Costs $& more', edited: true }), 'Send this: Costs $& more')
  assert.equal(replyOf({ reply: 'Make it shorter.', draft: 'Hi', edited: false }), 'Make it shorter.')
  assert.equal(replyOf({ reply: 'Looks good.', draft: 'Hi Nora', edited: true }), 'Looks good.\n\nHi Nora')
  assert.equal(saidOf({ verb: 'approvals', said: shortReply({ reply: 'Send this to Nora: {draft}', label: 'Send' }) }), 'You: Send this to Nora')
  assert.equal(shortReply({ reply: '{draft}', label: 'Use this' }), 'Use this')
  assert.equal(saidOf({ verb: 'declines' }), 'Declined')
  assert.equal(lacksDraft({ reply: 'Send this: {draft}', draft: ' \n' }), true)
  assert.equal(lacksDraft({ reply: 'Send this: {draft}', draft: 'Hi' }), false)
  assert.equal(lacksDraft({ reply: 'Not now', draft: '' }), false)
  assert.equal(placesDraft({ actions: [{ label: 'Send it', reply: 'Send this: {draft}' }, { label: 'Skip', reply: 'Skip it' }] }), true)
  assert.equal(placesDraft({ actions: [{ label: 'Looks good', reply: 'Looks good.' }] }), false)
})

test('cards keep their place, new ones join at the end or on top after a visit elsewhere, and the next one opens', () => {
  const seen = [ask('a'), ask('b')]
  assert.equal(keepOrder({ seen, asks: seen }), seen)
  assert.deepEqual(keepOrder({ seen, asks: [ask('c'), ask('b')] }).map((each) => each.id), ['a', 'b', 'c'])
  assert.deepEqual(onReturn({ seen, asks: [ask('c'), ask('b')] }).map((each) => each.id), ['c', 'b'])
  const order = ['a', 'b', 'c']
  assert.equal(openAfter({ order, live: new Set(order), open: undefined }), 'a')
  assert.equal(openAfter({ order, live: new Set(['a', 'c']), open: 'b' }), 'c')
  assert.equal(openAfter({ order, live: new Set(['a', 'b']), open: 'c' }), 'a')
  assert.equal(openAfter({ order, live: new Set(order), open: null }), null)
})

test('an answer that came too late says whether it expired or someone else answered', () => {
  const answer = { verb: 'approvals', body: { answer: { reply: 'Merge it. ' } } } as const
  assert.equal(tooLate({ answer, answered: { status: 'done', note: 'Merge it.' } }), undefined)
  assert.equal(tooLate({ answer, answered: { status: 'done', note: 'Wait.' } })?.title, 'Already answered')
  assert.equal(tooLate({ answer, answered: { status: 'declined', note: null } })?.title, 'Already answered')
  assert.equal(tooLate({ answer, answered: { status: 'expired', note: null } })?.title, 'This expired')
})

test('a card reads hints and Recommended when they are there, and ignores ones that are the wrong shape', () => {
  const card = (actions: object[]) => cardOf({ input: { title: 'Which way?', actions } })
  const read = card([{ label: 'Token', reply: 'Use a token', hint: 'Stores a CI secret.', recommended: true }, { label: 'Keys', reply: 'Use keys', hint: 3, recommended: 'yes' }])
  assert.deepEqual(read?.actions.map(({ hint, recommended }) => ({ hint, recommended })), [{ hint: 'Stores a CI secret.', recommended: true }, { hint: undefined, recommended: undefined }])
  assert.equal(hinted(read!), true)
  assert.equal(hinted(card([{ label: 'Send', reply: 'Send it', hint: ' ' }])!), false)
})

test('a card whose own answers already say no needs no Decline', () => {
  const says = (...labels: string[]) => refuses({ actions: labels.map((label) => ({ label, reply: label })) })
  assert.equal(says('Send it', 'Don’t send'), true)
  assert.equal(says('Yes', 'No'), true)
  assert.equal(says('Token', 'Notion'), false)
  assert.equal(says('Send it'), false)
})
