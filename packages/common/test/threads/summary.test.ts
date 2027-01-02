import { test } from 'node:test'
import assert from 'node:assert/strict'
import { headingOf, kindOf, labelOf, liveCall, stepLine, summaryOf } from '../../src/threads/summary.ts'
import type { ToolCall } from '../../src/threads/thread.ts'

const call = (change: Partial<ToolCall>): ToolCall => ({ id: 'c', tool: 'terminal', app: null, kind: 'other', label: 'Run git log', past: 'Ran git log', ms: 0, status: 'done', ...change })
const edit = (path: string) => call({ tool: 'write_file', kind: 'change', label: 'Write a file', past: 'Wrote a file', input: JSON.stringify({ path }) })
const search = call({ tool: 'web_search', kind: 'read', label: 'Search the web', past: 'Searched the web' })
const github = { connectionId: 'cn_1', app: 'GitHub' }

// The same sentences T3 Code's summarizeToolGroup gives.
test('steps next to each other are one sentence: what matters most, in order, and the rest counted', () => {
  assert.equal(summaryOf({ calls: [call({}), call({}), call({})] }), 'Ran 3 commands')
  assert.equal(summaryOf({ calls: [call({}), search, edit('a.ts'), edit('a.ts'), edit('b.ts')] }), 'Ran 1 command, changed 2 files, and performed 1 other action')
  assert.equal(summaryOf({ calls: [search, search, call({})] }), 'Searched the web 2 times and ran 1 command')
  assert.equal(summaryOf({ calls: [search] }), 'Searched the web')
  assert.equal(summaryOf({ calls: [call({ ...github, past: 'Read a PR' }), call({ ...github, past: 'Read the checks' })] }), 'Used GitHub')
  assert.equal(summaryOf({ calls: [call({}), call({ tool: 'check', past: 'CI passed', label: 'Check CI' })] }), 'Ran 1 command and CI passed')
})

test('apps come first, by name, beside what the bot did itself', () => {
  const linear = call({ connectionId: 'cn_2', app: 'Linear', past: 'Listed issues' })
  assert.equal(summaryOf({ calls: [call({}), call({ ...github, past: 'Merged a PR', kind: 'change' }), edit('a.ts'), search] }), 'Used GitHub, ran 1 command, changed 1 file, and performed 1 other action')
  assert.equal(summaryOf({ calls: [call(github), linear, call({})] }), 'Used GitHub and Linear and ran 1 command')
})

test('a count never mixes in the instruction a bot wrote, and only an edit changes a file', () => {
  const script = call({ tool: 'codemode', label: 'Compare the two lists', past: 'Compare the two lists' })
  const read = call({ tool: 'googledrive_list_files', label: 'List files', past: 'Listed files' })
  assert.equal(summaryOf({ calls: [script, call({}), call({ tool: 'share', label: 'Review the diff', past: 'Review the diff' })] }), 'Ran 1 script, ran 1 command, and performed 1 other action')
  assert.equal(summaryOf({ calls: [read, read] }), 'Listed files 2 times')
  assert.equal(kindOf('github_get_file_contents'), 'other')
})

test('the live row keeps the present tense between two steps, and has none after one that failed', () => {
  assert.equal(labelOf(liveCall([call({})])!), 'Running a command')
  assert.equal(liveCall([call({ status: 'failed' })]), undefined)
})

test('what failed says what it tried, and what was never allowed is left out', () => {
  assert.equal(summaryOf({ calls: [call({}), { ...search, status: 'failed' }] }), 'Ran 1 command and tried to search the web')
  assert.equal(summaryOf({ calls: [{ ...search, status: 'blocked' }, call({}), call({})] }), 'Ran 2 commands')
  assert.equal(summaryOf({ calls: [{ ...search, status: 'blocked' }] }), 'Tried to search the web')
})

test('a command is named by its program, without the folder it goes to, its variables or its shell', () => {
  const named = (command: string) => labelOf(call({ status: 'running', input: JSON.stringify({ command }) }))
  assert.deepEqual(['git log -3', 'cd app && npm test', 'CI=1 npx tsc', `bash -lc "cd x && rg 'a b'"`, '/usr/bin/python3 a.py'].map(named), ['Running git', 'Running npm', 'Running npx', 'Running rg', 'Running python3'])
  assert.deepEqual(['for f in *; do echo $f; done', '(cd a; ls)', ''].map(named), ['Running a command', 'Running a command', 'Running a command'])
})

test('a delete in an app that the bot described in its own words counts as the app', () => {
  const removed = call({ app: 'Notion', connectionId: 'cn_3', kind: 'delete', label: 'Remove the old page', past: 'Remove the old page' })
  assert.equal(summaryOf({ calls: [removed, removed, call({})] }), 'Used Notion and ran 1 command')
})

test('a thought goes by its last title, else its first sentence as it is written', () => {
  assert.equal(headingOf('**Read the config**\n\nIt has two parts.\n\n**Plan the fix**\n\nFirst'), 'Plan the fix')
  assert.equal(headingOf('I look at `app.ts` first. Then the tests.'), 'I look at app.ts first.')
  assert.equal(headingOf('I look at the'), 'I look at the')
  assert.deepEqual(['I look at the', 'I look at it. Then', '**Read the config**', '**Read the'].map((thought) => headingOf(thought, true)), [undefined, 'I look at it.', 'Read the config', undefined], 'one still being written has none until it is whole')
  assert.equal(headingOf(''), undefined)
})

test('a step names a raw command, a file or a search once, next to its words', () => {
  const line = (given: object) => stepLine({ id: 'a', app: null, kind: 'other', ms: 0, status: 'done', ...given } as ToolCall)
  const command = (input: string, more = {}) => line({ tool: 'terminal', label: 'Run a command', past: 'Ran a command', input: JSON.stringify({ command: input }, null, 1), ...more })
  assert.deepEqual(command('git status'), { label: 'Ran', hint: 'git status' })
  assert.deepEqual(command('/bin/bash -lc "cat -n \\"a b.js\\"; ls"', { status: 'running' }), { label: 'Running', hint: 'cat -n "a b.js"; ls' })
  assert.deepEqual(command('npm test\nls', { status: 'failed' }), { label: 'Ran', hint: 'npm test' })
  assert.deepEqual(command('rm -r x', { status: 'blocked' }), { label: 'Run', hint: 'rm -r x' })
  assert.deepEqual(command('git status', { label: 'Check the changes', past: 'Check the changes' }), { label: 'Check the changes' })
  const edit = { tool: 'write_file', label: 'Edit files', past: 'Edited files' }
  assert.deepEqual(line({ ...edit, input: JSON.stringify({ files: '/opt/data/home/web/a.js, b.js, c.js' }) }), { label: 'Edited', hint: 'web/a.js +2 more' })
  assert.deepEqual(line({ tool: 'read_file', label: 'Read a file', past: 'Read a file', status: 'running', input: JSON.stringify({ file_path: 'a.js' }) }), { label: 'Reading', hint: 'a.js' })
  assert.deepEqual(line({ tool: 'read_file', label: 'Read a file', past: 'Read a file' }), { label: 'Read a file' })
  assert.deepEqual(line({ tool: 'web_search', label: 'Search the web', past: 'Searched the web', input: JSON.stringify({ query: 'a "b"' }) }), { label: 'Searched the web', hint: 'a "b"' })
  assert.deepEqual(line({ tool: 'todo', label: 'Plan 1/3 · Fix it', past: 'Plan 1/3 · Fix it', input: '✓ Look' }), { label: 'Plan 1/3 · Fix it' })
})

test('the words a bot gave a step keep their grammar while it runs', () => {
  const label = (label: string) => labelOf({ id: 'a', tool: 'terminal', app: null, kind: 'other', ms: 0, status: 'running', label, past: label } as ToolCall)
  assert.equal(label('Read the code'), 'Reading the code')
  assert.equal(label('Read the code and run the tests'), 'Read the code and run the tests')
})
