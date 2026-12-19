import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { ToolCall } from '@openhut/common/threads/thread.ts'
import { workSummary, liveActivity, attachCalls, CUT_OFF, endedWork, durationOf, hintOf, inputShown, errorUnder, kindOf, orbOf, legacyWork, splitLive, withoutCards, stepsOf, summaryOf, troubleOf, stillFailing, withoutRetry, errorParts, agentRowHeight, headingOf, stackOf, runsOf } from '../../../src/features/threads/steps.ts'

test('pairs Hermes start and finish events, merges repeats and names call_tool by its app tool', () => {
  const steps = stepsOf([
    { tool: 'mcp__openhut__update_self', label: 'mcp__openhut__update_self', toolCallId: 'a', status: 'running' },
    { tool: 'mcp__openhut__update_self', toolCallId: 'a', status: 'completed' },
    { tool: 'mcp__openhut__update_self', label: 'mcp__openhut__update_self', toolCallId: 'b', status: 'running' },
    { tool: 'mcp__openhut__update_self', toolCallId: 'b', status: 'completed' },
    { tool: 'mcp__openhut__call_tool', label: 'excalidraw_draw', toolCallId: 'c', status: 'running' },
    { tool: 'execute_code', label: 'import subprocess print(1)', toolCallId: 'd', status: 'running' },
  ])
  assert.deepEqual(steps.map(({ title, count, done, detail }) => ({ title, count, done, detail })), [
    { title: 'update_self', count: 2, done: true, detail: undefined },
    { title: 'excalidraw_draw', count: 1, done: false, detail: undefined },
    { title: 'execute_code', count: 1, done: false, detail: 'import subprocess print(1)' },
  ])
  assert.equal(kindOf(steps[1].tool), 'app')
  assert.equal(kindOf(steps[2].tool), 'code')
  const left = attachCalls({ steps, calls: [{ tool: 'excalidraw_draw', connectionName: 'Excalidraw', outcome: 'allowed', reason: '', ms: 411 }, { tool: 'postgres_query', connectionName: 'DB', outcome: 'denied', reason: 'No grant.', ms: 3 }] })
  assert.equal(steps[1].call?.ms, 411)
  assert.deepEqual(left.map((call) => call.tool), ['postgres_query'])
})

test('reads events without ids, as older replies stored them', () => {
  assert.deepEqual(stepsOf([{ tool: 'call_tool', label: 'postgres_query' }]).map((step) => step.title), ['postgres_query'])
  assert.deepEqual(stepsOf([{ tool: 'mcp__openhut__ask_to_connect', label: 'Cloudflare' }]).map((step) => [step.title, step.detail]), [['ask_to_connect', undefined]])
})

test('hides the agent\'s own list_tools, describe_tool and read_skill steps and their calls', () => {
  assert.deepEqual(stepsOf([
    { tool: 'mcp__openhut__read_skill', label: 'mcp__openhut__read_skill', toolCallId: 'a', status: 'running' },
    { tool: 'mcp__openhut__read_skill', toolCallId: 'a', status: 'completed' },
    { tool: 'list_tools', status: 'completed' },
    { tool: 'mcp__openhut__describe_tool', label: 'linear_list_teams', toolCallId: 'b', status: 'completed' },
  ]), [])
  const steps = stepsOf([
    { tool: 'describe_tool', status: 'completed' },
    { tool: 'mcp__openhut__call_tool', label: 'linear_list_teams', toolCallId: 'c', status: 'completed' },
  ])
  assert.deepEqual(steps.map((step) => step.title), ['linear_list_teams'])
  const left = attachCalls({ steps, calls: [{ tool: 'describe_tool', connectionName: '', outcome: 'allowed', reason: '', ms: 2 }, { tool: 'linear_list_teams', connectionName: 'Linear', outcome: 'allowed', reason: '', ms: 323 }] })
  assert.deepEqual(left, [])
  assert.equal(steps[0].call?.ms, 323)
})

const call = (past: string, over: Partial<ToolCall> = {}): ToolCall => ({ id: past + Math.random(), tool: 'query', app: 'Postgres', kind: 'read', label: past.replace(/^Queried/, 'Query'), past, ms: 10, status: 'done', ...over })

test('the summary is past tense, grouped, changes first, at most two clauses and "and N more"', () => {
  assert.equal(summaryOf({ calls: [call('Queried Postgres')], ms: 0 }), 'Queried Postgres')
  assert.equal(summaryOf({ calls: [call('Queried Postgres'), call('Queried Postgres'), call('Queried Postgres')], ms: 0 }), 'Queried Postgres 3 times')
  assert.equal(summaryOf({ calls: [call('Searched issues in Linear'), call('Created issue in Linear', { kind: 'change' })], ms: 0 }), 'Created issue in Linear and searched issues in Linear')
  assert.equal(summaryOf({ calls: [call('Queried Postgres'), call('Queried Postgres'), call('Read CPU in DigitalOcean'), call('Searched the web'), call('Opened pull request in GitHub', { kind: 'change' })], ms: 0 }), 'Opened pull request in GitHub, queried Postgres twice and 2 more')
  assert.equal(summaryOf({ calls: [call('Deleted branch in GitHub', { kind: 'delete' }), call('Updated issue in Linear', { kind: 'change' })], ms: 0 }), 'Deleted branch in GitHub and updated issue in Linear')
})

test('failed and blocked calls are counted apart and left out of the sentence; a turn of only those says what it tried', () => {
  const work = { calls: [call('Listed projects in DigitalOcean'), call('Listed droplets in DigitalOcean', { status: 'blocked', label: 'List droplets in DigitalOcean', error: 'Set to Never in DigitalOcean.' }), call('Queried Postgres', { status: 'failed', error: 'connect ETIMEDOUT' })], ms: 0 }
  assert.equal(summaryOf(work), 'Listed projects in DigitalOcean')
  assert.deepEqual(troubleOf(work), { failed: 1, blocked: 1 })
  const tried = { calls: [call('Queried Postgres', { status: 'failed', error: 'connect ETIMEDOUT' })], ms: 0 }
  assert.equal(summaryOf(tried), 'Tried to query Postgres')
})

test('durations read as seconds or minutes', () => {
  assert.equal(durationOf(14_200), '14s')
  assert.equal(durationOf(72_000), '1m 12s')
})

test('older replies (tool chips plus gateway calls) become the same work, one call per repeat, blocked kept apart from failed', () => {
  const work = legacyWork({
    events: [{ tool: 'call_tool', label: 'postgres_query' }, { tool: 'call_tool', label: 'postgres_query' }, { tool: 'get_self' }],
    calls: [{ tool: 'postgres_query', connectionName: 'Postgres', outcome: 'failed', reason: 'Diagnose', ms: 5053 }, { tool: 'mcp_invoke_tool', connectionName: 'DigitalOcean', outcome: 'denied', reason: 'Find it', ms: 0 }],
  })
  assert.deepEqual(work?.calls.map((each) => [each.past, each.status, each.app, each.error]), [
    ['Checked postgres', 'failed', 'Postgres', undefined],
    ['Checked postgres', 'failed', 'Postgres', undefined],
    ['Invoke', 'blocked', 'DigitalOcean', undefined],
  ])
  assert.equal(legacyWork({ events: [{ tool: 'get_self' }], calls: [] }), undefined)
})

test('a call whose ask shows as its own card is left out of the work line; a turn of only those has no line', () => {
  const call = (id: string, status: ToolCall['status']): ToolCall => ({ id, tool: id, app: null, kind: 'other', label: id, past: id, ms: 1, status })
  const work = { ms: 1, calls: [call('connect_app', 'asked'), call('terminal', 'done'), call('call_tool', 'asked')] }
  assert.deepEqual(withoutCards(work)?.calls.map((each) => each.tool), ['terminal'])
  assert.equal(summaryOf(withoutCards(work) ?? work), 'terminal')
  assert.equal(withoutCards({ ms: 1, calls: [call('connect_app', 'asked'), call('update_self', 'asked')] }), undefined)
  assert.equal(withoutCards({ ms: 1, calls: [call('connect_app', 'asked')], error: 'Model failed' })?.error, 'Model failed')
})

test('while the turn runs, the finished calls stay folded and only the newest running call is the live line', () => {
  const call = (id: string, status: ToolCall['status']): ToolCall => ({ id, tool: 'terminal', app: null, kind: 'other', label: `Run ${id}`, past: `Ran ${id}`, ms: 1, status })
  const work = { ms: 1, calls: [call('a', 'done'), call('b', 'running'), call('c', 'running')] }
  const during = splitLive({ work, live: true })
  assert.equal(during.running?.id, 'c')
  assert.deepEqual(during.finished.calls.map((each) => each.id), ['a'])
  const after = splitLive({ work, live: false })
  assert.equal(after.running, undefined)
  assert.equal(after.finished, work)
})

test('a turn with nothing to say shows no "No reply" line; a failed turn shows its error under the reply unless the work line already holds it', () => {
  const ran: ToolCall = { id: 'a', tool: 'terminal', app: null, kind: 'other', label: 'Run a command', past: 'Ran a command', ms: 1, status: 'done' }
  assert.equal(errorUnder({ work: undefined, answered: false }), undefined)
  assert.equal(errorUnder({ work: { ms: 1, calls: [ran] }, answered: false }), undefined)
  assert.equal(errorUnder({ work: { ms: 1, calls: [ran], error: 'Overloaded' }, answered: false }), 'Overloaded')
  assert.equal(errorUnder({ work: { ms: 1, calls: [ran], error: 'Overloaded' }, answered: true }), undefined)
  assert.equal(errorUnder({ work: { ms: 1, calls: [], error: 'Overloaded' }, answered: true }), 'Overloaded')
})

test('a call\'s input folds away when it only repeats the hint beside its label', () => {
  assert.equal(hintOf('Fix the Safari login redirect'), 'Fix the Safari login redirect')
  assert.equal(inputShown('Fix the Safari login redirect'), undefined)
  assert.equal(inputShown('{}'), undefined)
  assert.equal(hintOf('{}'), undefined)
  assert.equal(hintOf('{\n  "x": 1\n}'), undefined, 'JSON without a leading string shows no hint')
  const json = '{\n  "title": "Fix the Safari login redirect",\n  "state": "doing"\n}'
  assert.equal(hintOf(json), 'Fix the Safari login redirect')
  assert.equal(inputShown(json), json)
})

test('a web, browser or search step shows the searching orb, anything else the working orb', () => {
  assert.deepEqual(['web_search', 'browser_navigate', 'mcp__openhut__list_tools', 'terminal', 'write_file'].map(orbOf), ['searching', 'searching', 'searching', 'working', 'working'])
})

test('an error row without a Retry button keeps the next step and drops Retry', () => {
  assert.equal(withoutRetry('Chief of Staff isn’t answering. Retry, or check it in Setup.'), 'Chief of Staff isn’t answering. Check it in Setup.')
  assert.equal(withoutRetry('Ops couldn’t answer. Retry.'), 'Ops couldn’t answer.')
  assert.equal(withoutRetry('Stopped.'), 'Stopped.')
})

test('a retry that fails again says still', () => {
  assert.equal(stillFailing('Ops isn’t answering. Retry, or check it in Setup.'), 'Ops still isn’t answering. Retry, or check it in Setup.')
  assert.equal(stillFailing('Ops couldn’t answer. Retry, or check it in Setup.'), 'Ops still couldn’t answer. Retry, or check it in Setup.')
})

test('an error splits into its one-line head and the Retry hint under it', () => {
  assert.deepEqual(errorParts('Chief of Staff still isn’t answering. Retry, or check it in Setup.'), { head: 'Chief of Staff still isn’t answering.', hint: 'Retry, or check it in Setup.' })
  assert.deepEqual(errorParts('Ops couldn’t answer. Retry.'), { head: 'Ops couldn’t answer.', hint: 'Retry.' })
  assert.deepEqual(errorParts('Something broke.'), { head: 'Something broke.', hint: '' })
})

test('every unanswered agent row in a multi-agent thread has one fixed height, whatever it says', () => {
  assert.match(agentRowHeight({ named: true, answered: false }), /^phone:h-\[\d+px\]$/)
  assert.equal(agentRowHeight({ named: true, answered: true }), '')
  assert.equal(agentRowHeight({ named: false, answered: false }), '')
})

test('the status line shows the latest thinking step, without Markdown marks', () => {
  assert.equal(headingOf('**Locating older sources**'), 'Locating older sources')
  assert.equal(headingOf('**Planning**\n\nI should check the demo first.\n'), 'I should check the demo first')
  assert.equal(headingOf('  \n'), undefined)
})

test('stacks tool calls: finished repeats share a square, older squares fold into a count', () => {
  const call = (id: string, tool: string, status: ToolCall['status'] = 'done'): ToolCall => ({ id, tool, app: null, kind: 'read', label: tool, past: tool, ms: 0, status })
  const searches = ['a', 'b', 'c'].map((id) => call(id, 'web_search'))
  const merged = stackOf([...searches, call('d', 'read_file'), call('e', 'web_search', 'running')])
  assert.deepEqual(merged.squares.map(({ key, count }) => [key, count]), [['a', 3], ['d', 1], ['e', 1]])
  assert.equal(merged.hidden, 0)
  const many = stackOf(['1', '2', '3', '4', '5', '6', '7'].map((id) => call(id, `tool_${id}`)))
  assert.deepEqual(many.squares.map((square) => square.key), ['3', '4', '5', '6', '7'])
  assert.equal(many.hidden, 2)
  assert.deepEqual(stackOf([call('x', 'terminal', 'failed'), call('y', 'terminal', 'failed')]).squares.length, 2)
  assert.deepEqual(runsOf([...searches, call('d', 'read_file'), call('f', 'web_search')]).map((run) => run.map((each) => each.id).join('')), ['abc', 'd', 'f'])
})

test('a finished reply whose step was still running shows that step as failed and says it stopped before it finished', () => {
  const done: ToolCall = { id: 'a', tool: 'write_file', app: null, kind: 'other', label: 'Write a file', past: 'Wrote a file', ms: 1, status: 'done' }
  const cut: ToolCall = { ...done, id: 'b', tool: 'terminal', label: 'Run a command', past: 'Ran a command', status: 'running' }
  const ended = endedWork({ ms: 9, calls: [done, cut] })
  assert.deepEqual(ended.calls.map((call) => call.status), ['done', 'failed'])
  assert.equal(errorUnder({ work: ended, answered: false }), CUT_OFF)
  assert.equal(endedWork({ ms: 9, calls: [done, cut], error: 'Stopped.' }).error, 'Stopped.')
  const whole = { ms: 1, calls: [done] }
  assert.equal(endedWork(whole), whole)
})

test('only the same running step and actor share one activity line', () => {
  const label = 'Compare the two schedules'
  const running = call('Compared schedules', { status: 'running', label })
  const agentId = 'scout'
  const presence = { agentId, state: 'working' as const, step: label }
  assert.equal(liveActivity({ agentId, running, presence }).inline, true)
  assert.equal(liveActivity({ agentId, running, step: '  Compare the\ntwo schedules ' }).inline, true)
  assert.equal(liveActivity({ agentId, running, thought: label }).inline, true)
  assert.equal(liveActivity({ agentId, presence }).inline, false)
  assert.equal(liveActivity({ agentId: 'other', running, presence }).inline, false)
  for (const step of ['Stopping…', 'Waiting', label + ' for June']) {
    assert.deepEqual(liveActivity({ agentId, running, presence, step }), { description: step, inline: false })
  }
  assert.deepEqual(liveActivity({ agentId, running, thought: 'Checking dates', presence: { ...presence, state: 'thinking' } }), { description: 'Checking dates', inline: false })
  assert.deepEqual(liveActivity({ agentId, running: { ...running, label: 'Thinking' } }), { description: 'Thinking', inline: false })
})

test('the accessible work summary keeps the full title and metadata when space is limited', () => {
  const label = 'Compare the weekly schedules '.repeat(5).trim()
  const now = call('Compared schedules', { label, status: 'running' })
  const calls = [...Array.from({ length: 4 }, () => call('Opened a file')), now]
  assert.equal(workSummary({ calls, ms: 21000 }, now).label, `${label} · 5 steps · 21s`)
  assert.equal(workSummary({ calls: [now], ms: 10000 }, now).label, label)
  const done = { calls: [call('Opened a file'), call('Read a file', { status: 'failed' }), call('Updated a file', { status: 'blocked' })], ms: 62000 }
  assert.equal(workSummary(done).label, 'Opened a file · 1m 2s · 1 failed · 1 blocked')
})
