import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { ConnectionCall } from '../../../src/plugins/connections/connection-service.ts'
import { withoutPlumbing } from '../../../src/server/threads/relay.ts'
import { connectionCall, builtIn, joinCalls, kindOf, labelOf, turnWork } from '../../../src/server/threads/work.ts'

test('labels come from the MCP title when there is one, else from the tool name, with the app and no raw ids', () => {
  assert.deepEqual(labelOf({ name: 'query', app: 'Postgres' }), { label: 'Query Postgres', past: 'Queried Postgres' })
  assert.deepEqual(labelOf({ name: 'list_teams', app: 'Linear' }), { label: 'List teams in Linear', past: 'Listed teams in Linear' })
  assert.deepEqual(labelOf({ name: 'list_issues', app: 'Linear', title: 'Search Issues' }), { label: 'Search issues in Linear', past: 'Searched issues in Linear' })
  assert.deepEqual(labelOf({ name: 'mcp_invoke_tool', app: 'DigitalOcean' }), { label: 'Use DigitalOcean', past: 'Used DigitalOcean' })
  assert.deepEqual(labelOf({ name: 'mcp_find_tools', app: 'DigitalOcean' }), { label: 'Find tools in DigitalOcean', past: 'Found tools in DigitalOcean' })
  assert.deepEqual(labelOf({ name: 'issue_comment', app: 'GitHub' }), { label: 'Comment on issue in GitHub', past: 'Commented on issue in GitHub' })
  assert.deepEqual(labelOf({ name: 'excalidraw_board', app: 'Excalidraw' }), { label: 'Use Excalidraw board', past: 'Used Excalidraw board' })
  assert.deepEqual(labelOf({ name: 'get_issue', app: 'Linear' }), { label: 'Read issue in Linear', past: 'Read issue in Linear' })
  assert.deepEqual(labelOf({ name: 'createPullRequest', app: 'GitHub' }), { label: 'Create pull request in GitHub', past: 'Created pull request in GitHub' })
  assert.deepEqual(labelOf({ name: 'COMPOSIO_MANAGE_CONNECTIONS', app: 'Composio' }), { label: 'Manage connections in Composio', past: 'Managed connections in Composio' })
})

test('built-in tools have plain labels and a kind; unknown ones are humanized', () => {
  assert.deepEqual(builtIn({ name: 'web_search', input: 'db alerts' }), { tool: 'web_search', app: null, kind: 'read', label: 'Search the web', past: 'Searched the web', input: 'db alerts' })
  assert.deepEqual(builtIn({ name: 'self' }), { tool: 'self', app: null, kind: 'read', label: 'Check its settings', past: 'Checked its settings' })
  assert.equal(builtIn({ name: 'browser_click' }).past, 'Used the browser')
  assert.equal(builtIn({ name: 'fetch_weather' }).past, 'Fetched weather')
  assert.deepEqual(builtIn({ name: 'terminal', input: 'git status --short' }), { tool: 'terminal', app: null, kind: 'other', label: 'Run a command', past: 'Ran a command', input: 'git status --short' }, 'a command never becomes the label; it shows when the step is opened')
  assert.deepEqual(['Bash', 'Edit', 'Grep', 'WebFetch'].map((name) => builtIn({ name }).past), ['Ran a command', 'Edited a file', 'Searched files', 'Read a web page'], 'Claude Code\'s tools read the same way')
})

test('kinds follow the app\'s annotations: reads, changes, deletes', () => {
  assert.equal(kindOf({ name: 'query', description: '', schema: {}, annotations: { readOnlyHint: true } }), 'read')
  assert.equal(kindOf({ name: 'create_issue', description: '', schema: {}, annotations: { readOnlyHint: false } }), 'change')
  assert.equal(kindOf({ name: 'drop', description: '', schema: {}, annotations: { destructiveHint: true } }), 'delete')
  assert.equal(kindOf({ name: 'mcp_invoke_tool', description: '', schema: {} }), 'other')
})

const record = (over: Partial<ConnectionCall>): ConnectionCall => ({ at: 0, name: 'postgres_query', connectionId: 'cn_pg', app: 'Postgres', spec: { name: 'query', description: '', schema: {}, annotations: { readOnlyHint: true } }, args: {}, outcome: 'allowed', ms: 5, ...over })
const chip = (id: string, name: string) => ({ start: 0, name, app: true, call: { id, tool: name, app: null, kind: 'other' as const, label: name, past: name, ms: 0, status: 'running' as const } })

test('each call joins its own outcome by its tool call id, in order, so repeats keep their own outcome and error', () => {
  const calls = joinCalls({
    chips: [chip('a', 'postgres_query'), chip('b', 'postgres_query'), chip('c', 'digitalocean_list_droplets'), { ...chip('d', 'web_search'), app: false }],
    records: [
      record({ output: '214', args: { sql: 'select 1' } }),
      record({ outcome: 'failed', error: 'connect ETIMEDOUT', ms: 5000 }),
      record({ name: 'digitalocean_list_droplets', app: 'DigitalOcean', connectionId: 'cn_do', outcome: 'denied', error: 'Set to Never in DigitalOcean.', spec: { name: 'list_droplets', description: '', schema: {}, annotations: { readOnlyHint: true } } }),
      record({ name: 'linear_list_teams', app: 'Linear', connectionId: 'cn_ln', spec: { name: 'list_teams', description: '', schema: {}, annotations: { readOnlyHint: true } } }),
    ],
  })
  assert.deepEqual(calls.map((call) => [call.id, call.past, call.status, call.error ?? call.output ?? '', call.ms]), [
    ['a', 'Queried Postgres', 'done', '214', 5],
    ['b', 'Queried Postgres', 'failed', 'connect ETIMEDOUT', 5000],
    ['c', 'Listed droplets in DigitalOcean', 'blocked', 'Set to Never in DigitalOcean.', 5],
    ['d', 'web_search', 'running', '', 0],
    ['call0', 'Listed teams in Linear', 'done', '', 5],
  ])
  assert.equal(calls[0].input, '{\n  "sql": "select 1"\n}')
  assert.equal(calls[2].connectionId, 'cn_do')
})

test('an asked call waits on the person', () => {
  assert.equal(joinCalls({ chips: [], records: [record({ outcome: 'asked' })] })[0].status, 'asked')
})

test('a call through a catch-all tool takes its label and kind from the inner action, not the gateway tool', () => {
  const call = connectionCall(record({
    name: 'digitalocean_mcp_invoke_tool', app: 'DigitalOcean', connectionId: 'cn_do', args: { name: 'databases/db-cluster-list' },
    spec: { name: 'mcp_invoke_tool', description: '', schema: {} },
    action: { spec: { name: 'databases/db-cluster-list', description: 'List databases', schema: {}, annotations: { readOnlyHint: true } }, label: 'List databases' },
  }))
  assert.deepEqual([call.tool, call.label, call.past, call.kind], ['databases/db-cluster-list', 'List databases in DigitalOcean', 'Listed databases in DigitalOcean', 'read'])
})

test('the bot\'s own description is the row\'s label when it gave one', async () => {
  const { turnWork } = await import('../../../src/server/threads/work.ts')
  const work = turnWork({ bot: { id: 'a-said', owner_id: 'o' }, session: 'a-said', started: Date.now() })
  const bash = await work.tool({ tool: 'Bash', toolCallId: 'b1', status: 'pending', label: 'pnpm test', description: 'Run the runtime tests' })
  assert.equal(bash?.calls[0].past, 'Run the runtime tests')
  assert.equal(bash?.calls[0].input, 'pnpm test', 'the command still shows when opened')
  const read = await work.tool({ tool: 'Read', toolCallId: 'r1', status: 'pending', label: 'Read work.ts' })
  assert.equal(read?.calls[1].past, 'Read a file', 'no description keeps the fixed label')
  const script = await work.tool({ tool: 'codemode', toolCallId: 'c1', status: 'pending', label: 'const open = await tools.call_tool({})', description: 'Count the open bugs in Linear' })
  assert.deepEqual([script?.calls[2].label, script?.calls[2].input], ['Count the open bugs in Linear', 'const open = await tools.call_tool({})'], 'a script reads as its description, its first line when opened')
  const bare = await work.tool({ tool: 'codemode', toolCallId: 'c2', status: 'pending', label: 'text(1)' })
  assert.deepEqual([bare?.calls[3].label, bare?.calls[3].past], ['Run a script', 'Ran a script'], 'a script without a description is never called codemode')
  const record: ConnectionCall = { at: Date.now(), name: 'list_issues', reason: 'Find open bugs about tool rows', connectionId: 'c', app: 'Linear', args: {}, outcome: 'allowed', ms: 5 }
  assert.equal(connectionCall(record).past, 'Find open bugs about tool rows')
})

test('a script that stopped to ask for an OK is asked, not failed', async () => {
  const work = turnWork({ bot: { id: 'none', owner_id: 'none' }, session: 's', started: Date.now() })
  await work.tool({ tool: 'codemode', toolCallId: 'a', status: 'pending', label: 'Open the PR' })
  await work.tool({ tool: 'codemode', toolCallId: 'a', status: 'asked' })
  assert.equal(work.done({})?.calls[0].status, 'asked')
})

test('a step that failed stays failed, also when the bot sent nothing else about it', async () => {
  const work = turnWork({ bot: { id: 'ag_workfail', owner_id: 'usr_workowner' }, session: 'ag_workfail', started: Date.now() })
  await work.tool({ tool: 'terminal', toolCallId: 'a', status: 'pending', description: 'Run the tests' })
  await work.tool({ tool: 'terminal', toolCallId: 'a', status: 'failed', error: 'This bot has no computer yet.' })
  assert.deepEqual(work.done({})?.calls.map((call) => [call.label, call.status, call.error]), [['Run the tests', 'failed', 'This bot has no computer yet.']])
})

test('a step the person stopped is stopped, and one cut off by an error failed', async () => {
  const work = turnWork({ bot: { id: 'ag_workstop', owner_id: 'usr_workowner' }, session: 'ag_workstop', started: Date.now() })
  await work.tool({ tool: 'terminal', toolCallId: 'a', status: 'in_progress', description: 'Run the tests' })
  assert.equal(work.done({ error: 'Stopped.', stopped: true })?.calls[0]?.status, 'stopped')
  assert.equal(work.done({ error: 'The model did not answer.' })?.calls[0]?.status, 'failed')
})

test('a bot keeping its own progress never shows as work, in a running reply or a saved one', async () => {
  const work = turnWork({ bot: { id: 'ag_workquie', owner_id: 'usr_workowner' }, session: 'ag_workquie', started: Date.now() })
  assert.equal(await work.tool({ tool: 'update_thread', toolCallId: 'a', status: 'running' }), undefined)
  await work.tool({ tool: 'call_tool', toolCallId: 'b', status: 'in_progress', label: 'update_thread', description: 'Update the plan' })
  assert.equal(await work.tool({ tool: 'call_tool', toolCallId: 'b', status: 'completed' }), undefined, 'its end carries no name')
  assert.equal(work.done({}), undefined)
  const call = { id: 'c', app: null, kind: 'change' as const, label: 'x', past: 'x', ms: 1, status: 'done' as const }
  const saved = (...tools: string[]) => withoutPlumbing({ id: 'm', role: 'assistant', parts: [{ type: 'data-work', id: 'work', data: { calls: tools.map((tool) => ({ ...call, tool })), ms: 1 } }] }).parts
  assert.deepEqual(saved('update_thread'), [])
  assert.deepEqual((saved('update_thread', 'terminal')[0] as unknown as { data: { calls: { tool: string }[] } }).data.calls.map((each) => each.tool), ['terminal'])
})
