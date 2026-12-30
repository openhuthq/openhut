import { test } from 'node:test'
import assert from 'node:assert/strict'
import { asidesOf, flowOf, inPlace, isWriting, replyOf, replyText, stoppedText, plainLine, withoutCut, wordsOf } from '../../src/threads/reply.ts'
import type { ToolCall } from '../../src/threads/thread.ts'

test('the reply is the text after the last tool step; text before a step belongs to the work', () => {
  const parts = [{ type: 'text', text: 'I need X' }, { type: 'data-work', data: { calls: [] } }, { type: 'data-step', data: {} }, { type: 'text', text: 'answer' }]
  assert.equal(replyText(parts), 'answer')
  assert.deepEqual(replyOf(parts).notes, ['I need X'])
})

test('words a model writes again after a break replace the ones it left, and earlier steps stay', () => {
  const text = (words: string) => ({ type: 'text', text: words })
  const parts = [text('First'), { type: 'data-step' }, text('It is'), { type: 'data-spec' }, { type: 'data-again' }, text('It w'), { type: 'data-again' }, text('It was')]
  assert.deepEqual(withoutCut(parts), [text('First'), { type: 'data-step' }, text('It was')])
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

test('copying a reply gives its words, lines and links without the marks, and code as it is', () => {
  const reply = '## Plan\n\n**Ship** it, see [the docs](https://a.example/x) and [Ops](/bots/ag_1).\n\n- `one`\n- 2 * 3\n\n```sh\n# run **all**\nnpm test `x`\n```\nDone.'
  assert.equal(wordsOf(reply), 'Plan\n\nShip it, see the docs (https://a.example/x) and Ops.\n\n- one\n- 2 * 3\n\n# run **all**\nnpm test `x`\nDone.')
})

test('a stopped reply says You to the one who stopped it, by name or by email', () => {
  const me = { name: 'Maya', email: 'maya@acme.example' }
  assert.deepEqual(['Maya', 'maya@acme.example', 'Omar', 'omar@acme.example', undefined].map((by) => stoppedText({ by, me })), ['You stopped this reply.', 'You stopped this reply.', 'Omar stopped this reply.', 'omar stopped this reply.', 'Stopped.'])
})

test('while a bot works, its words and steps show in the order they came', () => {
  const call = (id: string, status = 'done') => ({ id, status }) as ToolCall
  const step = (after?: string) => ({ type: 'data-step', data: { after } })
  const say = (text: string) => ({ type: 'text', text })
  const work = { type: 'data-work' }
  const calls = [call('a'), call('b'), call('ask', 'asked'), call('c', 'running')]
  const order = (parts: { type: string }[], made = calls) => flowOf({ parts, calls: made }).map((item) => Array.isArray(item) ? item.map(({ id }) => id).join('') : item)
  assert.deepEqual(order([say('On it.'), step(), work, say('Found it.'), step('b')]), [0, 'ab', 3, 'c'])
  assert.deepEqual(order([work, say('Found it.')], calls.slice(0, 2)), ['ab', 1], 'the next step has not started')
  assert.deepEqual(order([work, say('Asked you.'), step('ask'), say('Done.')]), ['ab', 1, 'c', 3])
  assert.deepEqual(order([]), ['abc'])
  const thought = { type: 'reasoning' }
  assert.deepEqual([[say('Hi')], [say('Hi'), thought], [say('Hi'), step('a'), work], [thought, say('Hi')], []].map(isWriting), [true, false, false, true, false])
})

test('once a reply is done, the short lines between its steps join the steps, and what is for the person stays', () => {
  const step = { type: 'data-step', data: {} }
  const later = { type: 'data-step', data: { after: 'a' } }
  const say = (text: string) => ({ type: 'text', text })
  const at = (seconds: number) => `msg_${(1_798_000_000_000 + seconds * 1000).toString(36).padStart(9, '0')}abcdef`
  const folded = (parts: { type: string }[], metadata?: object) => [...asidesOf({ id: at(0), parts, metadata })]
  assert.deepEqual(folded([say('I’ll check the logs.'), step, say('All 79 tests passed. Merging now.'), step, say('Merged.')]), [0, 2])
  assert.deepEqual(folded([say('Yes, it failed before it published.'), step, say('Found it.'), step, say('Fixed.')]), [2], 'an opening that answers')
  assert.deepEqual(folded([say('Node.js is covered, Python is next.'), later, say('Both are current.')]), [0], 'a first line after a step is no opening')
  for (const kept of ['Which branch do you want?', 'See https://a.example', 'Saved ~/report.pdf', '- one', 'Here it is:', 'x'.repeat(201), 'One.\nTwo.']) assert.deepEqual(folded([say('Hi.'), step, say(kept), step, say('Done.')]), [], kept)
  const parts = [say('Hi.'), step, say('Two tests left.'), step, say('Done.')]
  assert.deepEqual(folded(parts), [2])
  assert.deepEqual(folded(parts.slice(0, -1)), [], 'nothing else was said')
  for (const metadata of [{ failed: true }, { answers: [at(-1), at(30)] }, { inputIds: [at(-1), at(30)] }]) assert.deepEqual(folded(parts, metadata), [])
  assert.deepEqual(folded(parts, { answers: [at(-9), at(-1), at(2)] }), [2], 'two messages in a row are one request')
})

test('a message sent while the bot worked stays where it was sent, with the rest of the reply below it', () => {
  const call = (id: string, status = 'done') => ({ id, status }) as ToolCall
  const say = (text: string) => ({ type: 'text', text })
  const step = (after?: string) => ({ type: 'data-step', data: { after } })
  const read = (id: string, after: string) => ({ type: 'data-read', data: { id, after } })
  const work = (...calls: ToolCall[]) => ({ type: 'data-work', id: 'work', data: { calls, ms: 9 } })
  const user = (id: string) => ({ id, role: 'user', parts: [say(id)] })
  const reply = { id: 'r', role: 'assistant', metadata: { agentId: 'ops', stopped: true }, parts: [say('On it.'), step(), work(call('a'), call('b'), call('c')), read('q2', 'b'), say('Purple too.'), step('b'), say('Done.')] }
  const shown = (rows: { message: { id: string; role: string; parts: { type: string }[] }; queued?: boolean }[]) => inPlace(rows).map(({ message, queued }) => [message.id, !!queued, flowOf({ parts: message.parts, calls: (message.parts.find(({ type }) => type === 'data-work') as ReturnType<typeof work> | undefined)?.data.calls ?? [] }).map((item) => Array.isArray(item) ? item.map(({ id }) => id).join('') : (message.parts[item] as { text?: string }).text)] as const)
  assert.deepEqual(shown([{ message: user('q1') }, { message: reply }, { message: user('q2'), queued: true }, { message: user('q3'), queued: true }]), [
    ['q1', false, ['q1']], ['0-r', false, ['On it.', 'ab']], ['q2', false, ['q2']], ['r', false, ['Purple too.', 'c', 'Done.']], ['q3', true, ['q3']],
  ])
  const [, head, , tail] = inPlace<{ live?: boolean; message: { id: string; role: string; parts: { type: string }[]; metadata?: unknown } }>([{ message: user('q1') }, { live: true, message: reply }, { message: user('q2') }])
  assert.deepEqual([head!.live, tail!.live, head!.message.metadata, tail!.message.metadata], [false, true, { agentId: 'ops', coder: undefined, cut: true }, { agentId: 'ops', stopped: true, cut: true }])
  assert.deepEqual(inPlace([{ message: reply }]), [{ message: reply }], 'a message that is not on the page cuts nothing')
  const twice = { ...reply, id: 's' }
  assert.deepEqual(inPlace([{ message: reply }, { message: twice }, { message: user('q2') }]).map(({ message }) => message.id), ['0-r', 'q2', 'r', 's'], 'two bots that read it show it once')
  assert.deepEqual(inPlace([{ message: user('q2') }, { message: { ...twice, parts: [say('Hi.')] } }, { message: reply }]).map(({ message }) => message.id), ['0-r', 'q2', 's', 'r'], 'an answer from another bot stays under its question')
  assert.deepEqual(inPlace([{ message: { ...reply, parts: [{ type: 'reasoning', text: 'Hm' }, read('q2', 'x'), read('q3', 'x'), say('Hi.')] } }, { message: user('q2') }, { message: user('q3') }]).map(({ message }) => message.id), ['q2', 'q3', 'r'], 'nothing done yet leaves no gap')
})
