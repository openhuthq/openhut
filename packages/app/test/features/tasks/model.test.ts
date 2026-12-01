import { test } from 'node:test'
import assert from 'node:assert/strict'
import { activityLine, boardColumns, filterBoard, filterSearch, readFilter, toggled, canReopen, issueTip, moveTasks, cardItems, cardLine, groupTasks, needsYou, noteText, openCount, prTip, savedCollapsed, stepOrder, toggleCollapsed, when } from '../../../src/features/tasks/model.ts'
import type { Task, TaskActivity } from '@openhut/common/tasks.ts'

const NOW = Date.parse('2026-11-29T12:00:00Z')
const hoursAgo = (hours: number) => new Date(NOW - hours * 3_600_000).toISOString()

function task(id: string, patch: Partial<Task> = {}): Task {
  return { id, agentId: 'ag_1', title: id, details: null, state: 'todo', blockedOn: null, origin: { threadId: null, label: 'this chat' }, prs: [], issues: [], createdAt: hoursAgo(48), updatedAt: hoursAgo(1), closedAt: null, ...patch }
}

test('open tasks group by state, needs-you first, newest change first within a group', () => {
  const tasks = [task('a', { updatedAt: hoursAgo(5) }), task('b', { state: 'blocked' }), task('c', { updatedAt: hoursAgo(2) }), task('d', { state: 'review' })]
  const { groups } = groupTasks({ tasks, now: NOW })
  assert.deepEqual(groups.map((group) => group.label), ['Needs you', 'In review', 'To do'])
  assert.deepEqual(groups[2].tasks.map((each) => each.id), ['c', 'a'])
})

test('done this week stays in view; older done and canceled tasks go behind Show older', () => {
  const tasks = [task('fresh', { state: 'done', closedAt: hoursAgo(30) }), task('old', { state: 'done', closedAt: hoursAgo(24 * 9) }), task('dropped', { state: 'canceled', closedAt: hoursAgo(2) })]
  const { groups, older } = groupTasks({ tasks, now: NOW })
  assert.deepEqual(groups.map((group) => [group.id, group.tasks.map((each) => each.id)]), [['week', ['fresh']]])
  assert.deepEqual(older.map((each) => each.id).sort(), ['dropped', 'old'])
})

test('counts and step order follow the list', () => {
  const tasks = [task('a'), task('b', { state: 'blocked', updatedAt: hoursAgo(3) }), task('c', { state: 'done', closedAt: hoursAgo(1) })]
  assert.equal(openCount(tasks), 2)
  assert.equal(needsYou(tasks), 1)
  assert.deepEqual(stepOrder(tasks), ['b', 'a', 'c'])
})

test('folded groups are remembered per agent and survive bad storage', () => {
  const store = new Map<string, string>()
  const storage = { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => void store.set(key, value) }
  const folded = toggleCollapsed({ agentId: 'ag_1', collapsed: [], id: 'todo', storage: () => storage })
  assert.deepEqual(folded, ['todo'])
  assert.deepEqual(savedCollapsed({ agentId: 'ag_1', storage: () => storage }), ['todo'])
  assert.deepEqual(savedCollapsed({ agentId: 'ag_2', storage: () => storage }), [])
  assert.deepEqual(toggleCollapsed({ agentId: 'ag_1', collapsed: folded, id: 'todo', storage: () => storage }), [])
  store.set('openhut.tasks.collapsed.ag_3', 'not json')
  assert.deepEqual(savedCollapsed({ agentId: 'ag_3', storage: () => storage }), [])
})

test('a PR chip says its state, and checks only while it is open', () => {
  assert.equal(prTip({ number: 812, state: 'merged', checks: 'passing' }), '#812 · Merged')
  assert.equal(prTip({ number: 815, state: 'open', checks: 'failing' }), '#815 · Open · Checks failing')
  assert.equal(prTip({ number: 815, state: 'open', checks: null }), '#815 · Open')
  assert.equal(prTip({ number: 790, state: 'closed', checks: null }), '#790 · Closed')
  assert.equal(prTip({ number: 1, state: 'gone', checks: null }), '#1 · Deleted')
})

test('only done or canceled tasks reopen; everything else can be canceled', () => {
  assert.equal(canReopen('done'), true)
  assert.equal(canReopen('canceled'), true)
  assert.equal(canReopen('blocked'), false)
  assert.equal(canReopen('review'), false)
})

test('a note is trimmed, and empty or overlong notes are not sent', () => {
  assert.equal(noteText('  Check it on iPhone  '), 'Check it on iPhone')
  assert.equal(noteText('   '), undefined)
  assert.equal(noteText('x'.repeat(4001)), undefined)
})

test('activity lines name who did it, except a move to In review, which only a PR makes', () => {
  const base: TaskActivity = { id: 'e', kind: 'state', at: hoursAgo(1), by: { kind: 'agent', id: null, name: 'Dev' }, text: null, state: 'doing', pr: null }
  assert.equal(activityLine(base), 'Dev moved it to In progress')
  assert.equal(activityLine({ ...base, state: 'review' }), 'Moved to In review')
  assert.equal(activityLine({ ...base, state: 'done', by: { kind: 'github', id: null, name: 'GitHub' } }), 'Moved to Done')
  assert.equal(activityLine({ ...base, state: 'canceled', by: { kind: 'github', id: null, name: 'GitHub' }, text: 'Closed because #17943 closed' }), 'Closed because #17943 closed')
  assert.equal(activityLine({ ...base, kind: 'pr', state: null, pr: { number: 812, event: 'opened' } }), 'Dev opened #812')
  assert.equal(activityLine({ ...base, kind: 'pr', state: null, by: { kind: 'github', id: null, name: 'GitHub' }, pr: { number: 812, event: 'merged' } }), '#812 merged')
  assert.equal(activityLine({ ...base, kind: 'note', state: null, text: 'Found the cause.' }), 'Found the cause.')
})

test('task times read as the day and the time', () => {
  const now = new Date(2026, 10, 29, 18, 0).getTime()
  const at = (...parts: [number, number, number, number, number]) => new Date(...parts).toISOString()
  assert.equal(when(at(2026, 10, 29, 14, 3), now), 'today at 14:03')
  assert.equal(when(at(2026, 10, 28, 8, 52), now), 'yesterday at 8:52')
  assert.equal(when(at(2026, 10, 25, 8, 52), now), 'Nov 25 at 8:52')
  assert.equal(when(at(2025, 10, 28, 8, 52), now), 'Nov 28, 2025 at 8:52')
  assert.equal(when(at(2025, 11, 31, 23, 5), new Date(2026, 0, 1, 9, 0).getTime()), 'yesterday at 23:05')
})

test('chat cards parse what the runtime sends and drop anything else', () => {
  const items = cardItems([{ id: 'tk_1', title: 'Fix the Safari login redirect', state: 'doing', change: 'added', pr: null }, { nope: true }])
  assert.equal(items.length, 0)
  const good = cardItems([{ id: 'tk_1', title: 'Fix the Safari login redirect', state: 'review', change: 'linked', pr: 812 }])
  assert.equal(cardLine(good[0]), 'In review · #812')
  assert.equal(cardLine({ ...good[0], state: 'doing', change: 'added', pr: null }), 'Added a task · In progress')
})

test('canceled and older done tasks keep their place in the step order', () => {
  const tasks = [task('open'), task('dropped', { state: 'canceled', closedAt: hoursAgo(2), updatedAt: hoursAgo(2) }), task('old', { state: 'done', closedAt: hoursAgo(24 * 9), updatedAt: hoursAgo(24 * 9) })]
  assert.deepEqual(stepOrder(tasks), ['open', 'dropped', 'old'])
})

test('the icon toggles the popup; a row or chat card closes it and opens the task; the breadcrumb goes back to the popup and closes the split', () => {
  const closed = { popup: false, task: null }
  const listed = moveTasks({ view: closed, move: { type: 'icon' } })
  assert.deepEqual(listed, { popup: true, task: null })
  assert.deepEqual(moveTasks({ view: listed, move: { type: 'icon' } }), closed)
  assert.deepEqual(moveTasks({ view: listed, move: { type: 'closePopup' } }), closed)
  const opened = moveTasks({ view: listed, move: { type: 'open', id: 'tk_1' } })
  assert.deepEqual(opened, { popup: false, task: 'tk_1' })
  assert.deepEqual(moveTasks({ view: closed, move: { type: 'open', id: 'tk_2' } }), { popup: false, task: 'tk_2' })
  assert.deepEqual(moveTasks({ view: opened, move: { type: 'crumb' } }), listed)
  assert.deepEqual(moveTasks({ view: opened, move: { type: 'closeTask' } }), closed)
})

test('a linked Linear issue reads as its key, with title and state in the tip when known', () => {
  const linked: TaskActivity = { id: 'e', kind: 'issue', at: hoursAgo(1), by: { kind: 'agent', id: null, name: 'Dev' }, text: 'AP-123', state: null, pr: null }
  assert.equal(activityLine(linked), 'Dev linked AP-123')
  assert.equal(issueTip({ key: 'AP-123', title: 'Safari login loops', state: 'In Progress' }), 'AP-123 · Safari login loops · In Progress')
  assert.equal(issueTip({ key: 'AP-124', title: null, state: null }), 'AP-124')
})

test('the board: Needs you always shows, other columns only with tasks, Done keeps a week', () => {
  const tasks = [task('w', { state: 'doing' }), task('fresh', { state: 'done', closedAt: hoursAgo(30) }), task('old', { state: 'done', closedAt: hoursAgo(24 * 9) }), task('gone', { state: 'canceled' })]
  assert.deepEqual(boardColumns({ tasks, now: NOW }).map((column) => [column.label, column.tasks.map((each) => each.id)]), [['Needs you', []], ['Working on it', ['w']], ['Done', ['fresh']]])
  assert.deepEqual(boardColumns({ tasks: [task('t')], now: NOW }).map((column) => column.label), ['Needs you', 'To do'])
})

test('board filters round-trip through the URL query and pick columns and agents', () => {
  const filter = readFilter('?status=todo,blocked,bogus&agent=ag_2')
  assert.deepEqual(filter, { status: ['todo', 'blocked'], agent: ['ag_2'] })
  assert.equal(filterSearch(filter), '?status=todo,blocked&agent=ag_2')
  assert.equal(filterSearch({ status: [], agent: [] }), '')
  assert.deepEqual(toggled({ list: ['a', 'b'], value: 'a' }), ['b'])
  assert.deepEqual(toggled({ list: ['a'], value: 'b' }), ['a', 'b'])
  const tasks = [task('a'), task('b', { agentId: 'ag_2' }), task('c', { agentId: 'ag_2', state: 'doing' })]
  const columns = filterBoard({ tasks, filter, now: NOW })
  assert.deepEqual(columns.map((column) => [column.state, column.tasks.map((each) => each.id)]), [['blocked', []], ['todo', ['b']]])
  assert.equal(filterBoard({ tasks, filter: { status: [], agent: [] }, now: NOW }).length, 3)
})
