import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { NOTE_CHARS, type Note } from '../../../src/plugins/coders/adapter.ts'
import { claude } from '../../../src/plugins/coders/claude.ts'
import { codex } from '../../../src/plugins/coders/codex.ts'
import { gemini } from '../../../src/plugins/coders/gemini.ts'
import { applied } from '../../../src/plugins/coders/run.ts'

const lines = (...events: object[]) => events.map((event) => JSON.stringify(event)).join('\n')
const shape = (notes: Note[]) => notes.map((note) => [note.type, 'id' in note ? note.id : '', note.type === 'call' ? note.call.label : note.text.slice(0, 20)])

test('a Claude Code stream reads as its session, plan, status and notes, without a sub-bot\'s inside', () => {
  const tool = (id: string, name: string, input: object) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] } })
  const log = lines(
    { type: 'system', subtype: 'init', session_id: 's1' },
    tool('t0', 'TodoWrite', { todos: [{ content: 'Find it', status: 'completed' }, { content: 'Fix it', status: 'in_progress' }] }),
    { type: 'assistant', message: { content: [{ type: 'text', text: ' Meanwhile, look at the settings. ' }, { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'git status --short' } }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', is_error: true, content: [{ type: 'text', text: 'x'.repeat(NOTE_CHARS + 50) }] }] } },
    tool('t2', 'Bash', { command: 'npm test', description: 'Run the tests' }),
    { type: 'assistant', parent_tool_use_id: 't9', message: { content: [{ type: 'tool_use', id: 't3', name: 'Read', input: { file_path: '/r/a.ts' } }] } },
    { type: 'user', parent: null, results: [{ id: 't2', error: false, text: 'ok' }] },
  )
  const working = claude.read(`${log}\nnot json`)
  assert.equal(working.session, 's1')
  assert.equal(working.status, 'working')
  assert.deepEqual(working.plan, [{ text: 'Find it', done: true }, { text: 'Fix it', done: false }])
  assert.deepEqual(shape(working.notes), [['call', 't0', 'Update the plan'], ['text', '', 'Meanwhile, look at t'], ['call', 't1', 'Run a command'], ['result', 't1', 'xxxxxxxxxxxxxxxxxxxx'], ['call', 't2', 'Run the tests'], ['result', 't2', 'ok']])
  const ended = claude.read(lines({ type: 'result', subtype: 'error_max_turns', is_error: true, result: '' }))
  assert.equal(ended.status, 'failed')
  assert.deepEqual(shape(ended.notes), [['error', '', 'It stopped with an e']])
  assert.equal(claude.read(lines({ type: 'result', subtype: 'success', result: 'Done.' }, tool('t4', 'Read', {}))).status, 'working', 'a result is not the end while it carries on')
})

test('a Codex stream reads as its session, plan, status and notes, a command once although it starts and finishes', () => {
  const read = codex.read(lines(
    { type: 'thread.started', thread_id: 't1' },
    { type: 'item.started', item: { type: 'todo_list', items: [{ text: 'Find it', completed: true }, { text: 'Fix it', completed: false }] } },
    { type: 'item.started', item: { id: 'i1', type: 'command_execution', command: 'bash -lc ls' } },
    { type: 'item.completed', item: { id: 'i1', type: 'command_execution', command: 'bash -lc ls', aggregated_output: 'a\nb', exit_code: 2 } },
    { type: 'error', message: 'Reconnecting... 1/5 (stream disconnected before completion)' },
    { type: 'item.completed', item: { id: 'i2', type: 'agent_message', text: 'Done.' } },
    { type: 'turn.completed' },
  ))
  assert.deepEqual(read.notes.filter((note) => note.type === 'error'), [], 'a retry is not a failure')
  assert.equal(codex.read(lines({ type: 'turn.started' }, { type: 'error', message: 'Reconnecting... 2/5' })).status, 'working')
  assert.equal(codex.read(lines({ type: 'turn.failed', error: { message: 'stream disconnected' } })).status, 'failed')
  assert.equal(read.session, 't1')
  assert.equal(read.status, 'done')
  assert.deepEqual(read.plan, [{ text: 'Find it', done: true }, { text: 'Fix it', done: false }])
  const { texts, work } = applied({ message: undefined, notes: read.notes })
  assert.deepEqual(texts, ['Done.'])
  assert.equal(work.calls.length, 1)
  assert.deepEqual([work.calls[0]!.input, work.calls[0]!.status, work.calls[0]!.output], ['{\n "command": "ls"\n}', 'failed', 'a\nb'])
})

test('a Gemini stream joins its deltas into one note, pairs a tool call with its result and keeps the session', () => {
  const read = gemini.read(lines(
    { type: 'init', session_id: 'g1', model: 'auto' },
    { type: 'message', role: 'user', content: 'Fix it' },
    { type: 'message', role: 'assistant', content: ' Looking', delta: true },
    { type: 'message', role: 'assistant', content: ' at it. ', delta: true },
    { type: 'tool_use', tool_name: 'write_todos', tool_id: 'w1', parameters: { todos: [{ description: 'Find it', status: 'completed' }, { description: 'Fix it', status: 'in_progress' }] } },
    { type: 'tool_use', tool_name: 'run_shell_command', tool_id: 'c1', parameters: { command: 'ls' } },
    { type: 'tool_result', tool_id: 'c1', status: 'error', error: { message: 'no such dir' } },
    { type: 'tool_use', tool_name: 'replace', tool_id: 'c2', parameters: { file_path: 'a.ts' } },
    { type: 'tool_result', tool_id: 'c2', status: 'success', output: 'ok' },
    { type: 'result', status: 'success', stats: {} },
  ))
  assert.equal(read.session, 'g1')
  assert.equal(read.status, 'done')
  assert.deepEqual(read.plan, [{ text: 'Find it', done: true }, { text: 'Fix it', done: false }])
  assert.deepEqual(shape(read.notes), [['text', '', 'Looking at it.'], ['call', 'w1', 'Update the plan'], ['call', 'c1', 'Run a command'], ['result', 'c1', 'no such dir'], ['call', 'c2', 'Edit a file'], ['result', 'c2', 'ok']])
  const { work } = applied({ message: undefined, notes: read.notes })
  assert.deepEqual(work.calls.map((call) => [call.tool, call.status]), [['todo', 'running'], ['terminal', 'failed'], ['write_file', 'done']])
  const failed = gemini.read(lines({ type: 'result', status: 'error', error: { message: 'Quota exceeded' } }))
  assert.equal(failed.status, 'failed')
  assert.deepEqual(shape(failed.notes), [['error', '', 'Quota exceeded']])
})

test('a Gemini line resumes its session, drops the flags OpenHut sets and gets nothing from OpenHut', () => {
  const line = gemini.line({ args: ['--model', 'pro', '-y', '--output-format=json', '-r', 'old', '-p', 'x', 'Fix it'], session: 'g1', resume: true, threadId: 'th_1' })
  assert.equal(line, `gemini --output-format stream-json --approval-mode=yolo --skip-trust --resume 'g1' '--model' 'pro' '--prompt=Fix it' || { [ $? = 41 ] && echo '${JSON.stringify({ type: 'result', status: 'error', error: { message: 'Gemini isn\'t signed in on this computer.' } }).replaceAll('\'', '\'\\\'\'')}'; }`)
  assert.ok(gemini.line({ args: ['- Fix A\n- Fix B'], session: '', resume: false, threadId: 'th_1' }).includes(`'--prompt=- Fix A\n- Fix B'`))
  assert.ok(!gemini.line({ args: ['Go'], session: '', resume: false, threadId: 'th_1' }).includes('--resume'))
  assert.deepEqual(gemini.env({ gateway: 'http://gw', token: 'tok' }), {})
  assert.equal(gemini.read(lines({ type: 'result', status: 'error', error: { message: 'Gemini isn\'t signed in on this computer.' } })).notes[0]!.type, 'error')
})

test('Claude Code and Codex get the bot\'s apps for their own thread, with the token only in the environment', async () => {
  const run = promisify(execFile)
  const argsOf = async (line: string) => (await run('sh', ['-c', `${line.split(' ')[0]}() { printf '%s\\n' "$@"; }; ${line}`], { env: { ...process.env, CODEX_FLAGS: '', OPENHUT_GATEWAY: 'http://gw', OPENHUT_AGENT_TOKEN: 'secret-token' } })).stdout.split('\n')
  const claudeArgs = await argsOf(claude.line({ args: ['Fix it'], session: 's1', resume: true, threadId: 'th_1' }))
  assert.equal(claudeArgs[claudeArgs.indexOf('--allowedTools') + 1], 'TodoWrite', 'every model keeps the to-do list the Plan card is drawn from')
  assert.equal(claude.env({ gateway: 'http://gw', token: 't' }).CLAUDE_CODE_ENABLE_TASKS, '0')
  assert.deepEqual(JSON.parse(claudeArgs[claudeArgs.indexOf('--mcp-config') + 1]!), { mcpServers: { openhut: { type: 'http', alwaysLoad: true, url: '${OPENHUT_GATEWAY}/mcp/th_1', headers: { Authorization: 'Agent ${OPENHUT_AGENT_TOKEN}' } } } })
  const codexArgs = await argsOf(codex.line({ args: ['Fix it'], session: '', resume: false, threadId: 'th_1' }))
  assert.ok(codexArgs.includes('mcp_servers.openhut.url=http://gw/mcp/th_1'))
  assert.ok(codexArgs.includes('mcp_servers.openhut.bearer_token_env_var=OPENHUT_AGENT_TOKEN'))
  assert.match(codex.env({ gateway: 'http://gw', token: 'tok' }).CODEX_FLAGS!, /-c model_providers\.openhut\.http_headers\.x-openai-actor-authorization=openhut/)
  assert.ok(![...claudeArgs, ...codexArgs].some((arg) => arg.includes('secret-token')))
})

test('Codex enables live search once on new and resumed runs, and Claude Code keeps its built-in tools', () => {
  for (const resume of [false, true]) {
    const run = { args: ['Search for the release'], session: 's1', resume, threadId: 'th_1' }
    const line = codex.line({ ...run, args: [...(resume ? ['--search'] : []), ...run.args] })
    assert.match(line, / --search exec /)
    assert.equal(line.match(/--search/g)?.length, 1)
    assert.doesNotMatch(claude.line(run), /--tools|--disallowed-?tools/i)
  }
})

test('an app call reads as what it is for, from Claude Code and Codex alike', () => {
  const input = { name: 'linear_create_issue', description: 'File the login bug', arguments: { title: 'Login' } }
  const fromClaude = claude.read(lines({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'mcp__openhut__call_tool', input }] } })).notes[0]
  const fromCodex = codex.read(lines({ type: 'item.started', item: { id: 't1', type: 'mcp_tool_call', server: 'openhut', tool: 'call_tool', arguments: input } })).notes[0]
  for (const note of [fromClaude, fromCodex]) assert.deepEqual(note?.type === 'call' && note.call, { tool: 'linear_create_issue', label: 'File the login bug', past: 'File the login bug', kind: 'other', input: '{\n "title": "Login"\n}' })
})
