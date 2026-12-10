import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runOf } from '../../src/threads/coder.ts'

const lines = (...events: object[]) => events.map((event) => JSON.stringify(event)).join('\n')

test('a Claude Code stream becomes a plan, steps, files and its answer', () => {
  const tool = (name: string, input: object) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', name, input }] } })
  const log = lines(
    { type: 'system', subtype: 'init', session_id: 's1' },
    tool('TodoWrite', { todos: [{ content: 'Find it', status: 'completed' }, { content: 'Fix it', status: 'in_progress' }, { content: 'Test it', status: 'pending' }] }),
    tool('Read', { file_path: '/r/src/chat.tsx' }),
    tool('Edit', { file_path: '/r/src/chat.tsx', old_string: 'a', new_string: 'a\nb\nc' }),
  )
  const working = runOf({ coder: 'claude', log: `${log}\nnot json` })
  assert.equal(working.status, 'working')
  assert.equal(working.session, 's1')
  assert.deepEqual(working.plan.map((item) => item.state), ['done', 'doing', 'todo'])
  assert.deepEqual(working.steps, [{ text: 'Read src/chat.tsx', done: true }, { text: 'Edited src/chat.tsx', done: false }])
  assert.deepEqual(working.files, [{ path: '/r/src/chat.tsx', added: 3, removed: 1 }])
  const done = runOf({ coder: 'claude', log: `${log}\n${lines({ type: 'result', subtype: 'success', result: 'Wired it in.', session_id: 's1' })}` })
  assert.equal(done.status, 'done')
  assert.equal(done.text, 'Wired it in.')
  assert.ok(done.steps.every((step) => step.done))
})

test('a Codex stream becomes a plan, steps, files and its answer', () => {
  const log = lines(
    { type: 'thread.started', thread_id: 't1' },
    { type: 'item.started', item: { type: 'todo_list', items: [{ text: 'Find it', completed: true }, { text: 'Fix it', completed: false }] } },
    { type: 'item.started', item: { type: 'command_execution', command: 'bash -lc npm test' } },
    { type: 'item.completed', item: { type: 'command_execution', command: 'bash -lc npm test' } },
    { type: 'item.completed', item: { type: 'file_change', changes: [{ path: 'src/a.ts', kind: 'update' }] } },
    { type: 'item.completed', item: { type: 'agent_message', text: 'Done.' } },
    { type: 'turn.completed' },
  )
  const run = runOf({ coder: 'codex', log })
  assert.equal(run.session, 't1')
  assert.equal(run.status, 'done')
  assert.equal(run.text, 'Done.')
  assert.deepEqual(run.plan.map((item) => item.state), ['done', 'doing'])
  assert.deepEqual(run.steps, [{ text: 'Ran npm test', done: true }, { text: 'Edited src/a.ts', done: true }])
  assert.deepEqual(run.files, [{ path: 'src/a.ts', added: 0, removed: 0 }])
})
