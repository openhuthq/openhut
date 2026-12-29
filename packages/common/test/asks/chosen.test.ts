import { test } from 'node:test'
import assert from 'node:assert/strict'
import { answerLine, chosenIn } from '../../src/asks/chosen.ts'

test('an answered card names the button that was pressed, and a typed answer names none', () => {
  const actions = [{ label: 'Send both', reply: 'Send both now.' }, { label: 'Send', reply: 'Send this: {draft}' }, { label: 'Use this', reply: '{draft}' }]
  assert.equal(chosenIn({ actions, note: 'Send both now.' }), 'Send both')
  assert.equal(chosenIn({ actions, note: 'Send this: Hi Nora' }), 'Send')
  assert.equal(chosenIn({ actions, note: 'Send both now.\n\nHi Nora, edited' }), 'Send both', 'sent with the draft they edited')
  assert.equal(chosenIn({ actions, note: 'Only the first one' }), undefined)
  assert.equal(chosenIn({ actions, note: null }), undefined)
  assert.equal(chosenIn({ note: 'Send both now.' }), undefined, 'not a card')
})

test('an answered card says who answered and what they chose, and keeps your own typed words', () => {
  const ask = { status: 'done', note: 'Send both now.', input: { actions: [{ label: 'Send both', reply: 'Send both now.' }] } }
  assert.equal(answerLine({ ask }), 'You chose Send both')
  assert.equal(answerLine({ ask, name: 'Maya' }), 'Maya chose Send both')
  assert.equal(answerLine({ ask: { ...ask, note: null }, name: 'Maya' }), 'Maya answered')
  assert.equal(answerLine({ ask: { ...ask, status: 'declined' }, name: 'Maya' }), 'Maya declined')
  assert.deepEqual([{ ...ask, note: 'Only the first' }, { ...ask, status: 'declined' }, { ...ask, status: 'expired' }].map((each) => answerLine({ ask: each })), [undefined, undefined, undefined])
})
