import { test } from 'node:test'
import assert from 'node:assert/strict'
import { threadPreview, withRunResults } from '../../../src/features/threads/run-activity.ts'

const firstReply = { preview: 'Codex is on it.', previewBy: 'qa' }
const task = { firstReply, lead: 'qa', members: ['qa'], replies: 2, preview: 'Two fixes ready.', previewBy: 'qa' }

test('coding tasks show the latest bot result, ordinary threads keep their first reply', () => {
  for (const coder of ['codex', 'claude', 'gemini'] as const) {
    assert.deepEqual(threadPreview({ ...task, replyCoders: [coder] }), { text: task.preview, by: 'qa' })
  }
  assert.equal(threadPreview(task).text, firstReply.preview)
  assert.equal(threadPreview({ ...task, replyCoders: ['codex'], previewBy: 'a@example.com' }).text, firstReply.preview)
  assert.equal(threadPreview({ ...task, replyCoders: ['codex'], replies: 0 }).text, '')
})

const text = { type: 'text' }
const runs = { type: 'data-runs', data: [{ id: 'one' }, { id: 'two' }] }
const start = { id: 'msg_000000001', role: 'assistant', parts: [text, runs] }
const result = { id: 'msg_000000002', role: 'assistant', parts: [text] }

test('continued replies show activity once below the result without editing saved messages', () => {
  const display = withRunResults([start, result], 'qa')
  assert.deepEqual(display.get(start)?.parts, [text])
  assert.deepEqual(display.get(result)?.parts, [text, runs])
  assert.deepEqual(start.parts, [text, runs])
  assert.deepEqual(result.parts, [text])
})

test('activity stays with its source across people, bots, time gaps, errors and other runs', () => {
  for (const next of [
    { ...result, role: 'user' }, { ...result, metadata: { agentId: 'ops' } },
    { ...result, id: 'msg_000010000' }, { ...result, metadata: { failed: true } },
    { ...result, parts: [text, runs] },
  ]) assert.equal(withRunResults([start, next], 'qa').size, 0)
})
