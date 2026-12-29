import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Ask } from '@openhut/common/asks/ask.ts'
import { answeredBy, changedLines, lineDiff, mayAnswer, outcomeOf, toolAnswer, toolChoices, undoable, waitingFor } from '../../src/lib/asks.ts'

test('update_self shows the instructions diff: removed lines struck, new lines added, kept lines plain', () => {
  assert.deepEqual(lineDiff({ before: '# Dev\nAnswer briefly.\n', after: '# Dev\nWatch the inbox.' }), [
    { kind: 'gone', text: 'Answer briefly.' },
    { kind: 'same', text: '# Dev' },
    { kind: 'added', text: 'Watch the inbox.' },
  ])
})

test('update_self lists only the changed lines and counts them, hiding the kept ones', () => {
  assert.deepEqual(changedLines({ before: '# Dev\n\nAnswer briefly.\nBe kind.', after: '# Dev\n\nWatch the inbox.\nBe kind.' }), {
    lines: [{ kind: 'gone', text: 'Answer briefly.' }, { kind: 'added', text: 'Watch the inbox.' }],
    removed: 1,
    added: 1,
    unchanged: 2,
  })
})

test('call_tool warns that a destructive action can\'t be undone and still offers Always allow', () => {
  assert.equal(undoable({ input: { tool: 'run', destructive: true } }), true)
  assert.equal(undoable({ input: { tool: 'delete_issue' } }), false)
  assert.deepEqual(toolChoices(), ['once', 'decline', 'always'])
})

test('call_tool: Always allow approves for good, Allow once approves this time, Decline declines', () => {
  assert.deepEqual(toolAnswer('always'), { verb: 'approvals', body: { answer: { always: true } } })
  assert.deepEqual(toolAnswer('once'), { verb: 'approvals', body: { answer: { always: false } } })
  assert.deepEqual(toolAnswer('decline'), { verb: 'declines', body: {} })
})

test('an answered request says how it ended, in the same words everywhere', () => {
  const ended = (given: Partial<Parameters<typeof outcomeOf>[0]>) => outcomeOf({ kind: 'send_card', status: 'done', note: null, input: {}, ...given })
  assert.equal(ended({ status: 'open' }), undefined)
  assert.deepEqual([ended({ note: 'Use blue' }), ended({}), ended({ kind: 'add_connection' }), ended({ kind: 'add_webhook' })], ['Use blue', 'Answered', 'Connected', 'Approved'])
  assert.deepEqual([ended({ kind: 'call_tool' }), ended({ kind: 'call_tool', input: { always: true } })], ['Allowed once', 'Always allowed'])
  assert.deepEqual([ended({ status: 'declined' }), ended({ status: 'declined', note: 'Make it shorter' }), ended({ status: 'expired' })], ['Declined', 'Declined: Make it shorter', 'Expired'])
})

test('an answer shows its own words on the tap, before the server replies', () => {
  const ask = { id: 'ask_1', kind: 'send_card', status: 'open', yours: true, note: null, input: { title: 'Which colour?' } } as unknown as Ask
  const said = (verb: 'approvals' | 'declines', body: object) => outcomeOf({ ...ask, ...answeredBy({ verb, body })(ask) })
  assert.equal(said('approvals', { answer: { reply: 'Use blue' } }), 'Use blue')
  assert.equal(said('declines', { note: 'Ask me on Monday' }), 'Declined: Ask me on Monday')
  assert.deepEqual(answeredBy({ verb: 'approvals', body: { answer: { always: true } } })(ask).input, { title: 'Which colour?', always: true })
})

test('the server says who may answer a question, and the bot decides only when it did not', () => {
  const may = (yours: boolean | undefined, canEdit: boolean, anyone = false) => mayAnswer({ bot: { canEdit }, ask: { yours, anyone } })
  assert.equal(may(true, false), true)
  assert.equal(may(false, true), false)
  assert.deepEqual([may(undefined, true), may(undefined, false), may(undefined, false, true)], [true, false, true])
  const waiting = (owner: string | null, anyone = false, canEdit = false) => waitingFor({ bot: { name: 'Ops', owner, canEdit }, ask: { anyone }, nameOf: () => 'Maya' })
  assert.deepEqual([waiting('maya@acme.example'), waiting(null), waiting(null, true), waiting('maya@acme.example', false, true)], ['Waiting for Maya', 'Waiting for Ops’s owner', 'Waiting for the person who was asked', 'Waiting for an admin'])
})
