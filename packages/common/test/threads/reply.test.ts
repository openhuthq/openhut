import { test } from 'node:test'
import assert from 'node:assert/strict'
import { replyOf, replyText, plainLine } from '../../src/threads/reply.ts'

test('the reply is the text after the last tool step; text before a step belongs to the work', () => {
  const parts = [{ type: 'text', text: 'I need X' }, { type: 'data-work', data: { calls: [] } }, { type: 'data-step', data: {} }, { type: 'text', text: 'answer' }]
  assert.equal(replyText(parts), 'answer')
  assert.deepEqual(replyOf(parts).notes, ['I need X'])
})

test('a reply with no tool step is all its text, cards and all', () => {
  const parts = [{ type: 'text', text: 'Deploy is ready.' }, { type: 'data-spec', data: {} }, { type: 'text', text: 'Approve?' }]
  assert.equal(replyText(parts), 'Deploy is ready.\n\nApprove?')
  assert.deepEqual(replyOf(parts), { notes: [], reply: parts })
})

test('a preview drops the marks but keeps the stars, tildes and sums people mean', () => {
  assert.equal(plainLine('## Plan\n**Bold**, *soft* and ***both***, `code`, ~~old~~, [docs](https://a.example)'), 'Plan Bold, soft and both, code, old, docs')
  assert.equal(plainLine('0 9 * * 1-5 and 2 * 3 * 4, 3*4 in ~5 minutes'), '0 9 * * 1-5 and 2 * 3 * 4, 3*4 in ~5 minutes')
  assert.equal(plainLine('* one\n* two'), 'one two')
  assert.equal(plainLine('Draft:\n\n```message\nHi Sam\n```\n```npm test```'), 'Draft: Hi Sam npm test')
})
