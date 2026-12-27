import { addressedText } from '../../src/threads/reply.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mainTask, taskDetail, executionError, executionSteps, activityRuns, activityPreview, blockedGroups, botActivity, historyPath, tasksByRoot } from '../../src/threads/activity.ts'
import type { LiveBotBoard, LiveThreadBoard } from '../../src/live.ts'

const live = (id: string, taskId?: string): LiveThreadBoard => ({ id, taskId, agent: { state: 'working' }, typing: [] })
const board = (...threads: LiveThreadBoard[]) => ({ id: 'ops', threads, activity: 'working' } as LiveBotBoard)
const task = { id: 'order', agentId: 'ops', title: 'Order', turns: [], waiting: false, archived: false, activeWork: true, progress: null }
test('one visible task across the owner turn, handoff, and worker, even with an unrelated approval', () => {
  const items = [task, { ...task, id: 'refund', waiting: true, activeWork: false }]
  const worker = live('codex', 'order')
  worker.startedAt = '2026-12-26T09:01:00.000Z'
  const routine = live('daily')
  assert.equal(botActivity('ops', board(worker, routine), items).startedAt, worker.startedAt)
  assert.equal(botActivity('ops', board(live('ops', 'order'), worker, routine), items).label, 'Working · 2 tasks')
  assert.equal(botActivity('ops', board(worker, routine), items).count, 2)
  assert.equal(botActivity('ops', board(routine), items).label, 'Working')
  assert.equal(botActivity('ops', board(), items).label, undefined)
  assert.equal(botActivity('ops', board(), [task]).label, undefined)
})
test('typing, other bots and idle tasks never keep Working on', () => {
  const idle = live('typing')
  idle.agent.state = 'idle'
  assert.equal(botActivity('ops', board(idle), []).count, 0)
  assert.equal(botActivity('ops', undefined, [task, { ...task, id: 'another', agentId: 'other' }]).count, 1)
  assert.equal(historyPath('th_a', 'msg_1+2'), '/api/threads/th_a/history?before=msg_1%2B2')
})

test('group the same blocker per bot and keep questions separate', () => {
  const at = new Date().toISOString()
  const paused = { ...task, activeWork: false, progress: { state: 'blocked' as const, waitingOn: 'Computer unavailable', steps: [], links: [], owner: null, at } }
  const second = { ...paused, id: 'timer' }
  const pending = { ...paused, waiting: true, id: 'approval', progress: { ...paused.progress, state: 'needs_you' as const } }
  const groups = blockedGroups([paused, second, pending, { ...paused, agentId: 'another', id: 'other' }, { ...paused, id: 'different', progress: { ...paused.progress, waitingOn: 'Offline' } }, task])
  assert.deepEqual(groups.map(group => group.map(t => t.id)), [['order', 'timer'], ['other'], ['different']])
  assert.equal(botActivity('ops', board(), [paused, pending]).label, undefined)
})

test('a clipped table stays in history and fresh replies take precedence over old steps', () => {
  const progress = { at: '2026-12-25', state: 'done' as const, steps: [{ text: 'Restart skipped', done: true }], links: [], waitingOn: null, owner: null }
  const task = { preview: 'Done. | A | B | |---|---|', progress, lastReplyAt: '2026-12-26' }
  assert.equal(activityPreview(task), 'Done.')
  assert.equal(activityPreview({ ...task, lastReplyAt: '2026-12-24' }), 'Restart skipped')
})

test('activity expands each execution once, including saved runs missing from messages', () => {
  const run = { id: 'one', coder: 'codex' as const, title: 'Restore icon' }
  const older = { ...run, id: 'two' }
  const parts = [{ type: 'data-runs', data: [run, run, null] }]
  assert.deepEqual(activityRuns([{ id: 'a', role: 'assistant', parts }, { id: 'b', role: 'user', parts: [{ type: 'data-runs', data: [{ ...run, id: 'fake' }] }] }], [run, older]), [run, older])
})

test('only hide the explicit address of the current bot at the start of the message', () => {
  const metadata = { mentions: [{ kind: 'agent', id: 'g', name: 'Growth' }] }
  assert.equal(addressedText('@Growth try it', 'g', metadata), 'try it')
  assert.equal(addressedText('@Growth try it', 's', metadata), '@Growth try it')
  assert.equal(addressedText('Ask @Growth', 'g', metadata), 'Ask @Growth')
  assert.equal(addressedText('@Growth', 'g', metadata), '@Growth')
})

test('failed startup has a readable reason and no synthetic completed task', () => {
  assert.equal(executionError("Didn't start: OpenHut couldn't wake the bot: Sandbox bx_123"), 'The workspace didn’t start.')
  assert.equal(executionError('Build failed'), 'Build failed')
  assert.deepEqual(executionSteps({ title: 'Clear chat', progress: { state: 'blocked', waitingOn: null, owner: null, steps: [{ text: 'Clear chat', done: true }], links: [] } }), [])
})

test('the first chat response groups messages before live task lists arrive', () => {
  const one = { root: 'price', archived: false }
  const two = { root: 'timer', archived: true }
  assert.deepEqual([...tasksByRoot([one, two]).values()], [one, two])
  const settled = { ...one, archived: true }
  const reopened = { ...two, archived: false }
  const groups = tasksByRoot([one, two], [reopened], [settled])
  assert.equal(groups.get('price'), settled)
  assert.equal(groups.get('timer'), reopened)
})

test('a Main task has a request and plan before any reply, then its answer or delegated activity', () => {
  const progress = { state: 'working' as const, steps: [{ text: 'Check redirects', done: false }], links: [], owner: null, waitingOn: null }
  const thread = { source: 'app' as const, replies: 0, progress, messages: [{ id: 'root', role: 'user' as const, parts: [{ type: 'text', text: 'Fix SEO' }] }] }
  const during = taskDetail(thread)
  assert.equal(during.request, 'Fix SEO')
  assert.deepEqual(during.progress?.steps, progress.steps)
  assert.equal(mainTask(board(live('ops', 'seo'))), 'seo')
  assert.equal(mainTask(board(live('other', 'seo'))), undefined)
  assert.equal(taskDetail(thread, { answer: 'Fixed' }).answer, 'Fixed')
  const delegated = taskDetail(thread, { answer: 'Checking', runs: [{ id: 'worker', coder: 'codex', title: 'Check' }] })
  assert.equal(delegated.runs.length, 1)
  assert.equal(delegated.answer, undefined)
  assert.equal(delegated.request, undefined)
  assert.equal(taskDetail({ ...thread, source: 'slack' }).request, undefined)
})
