import { test } from 'node:test'
import assert from 'node:assert/strict'
import { groupsOf, needsCount, rowStatus, shown, sideThreads, type Row, type RowStatus } from '../../../src/features/threads/sidebar.ts'
import type { SourcedThread } from '../../../src/lib/places.ts'

const thread = (id: string, minutes: number, extra: Partial<SourcedThread> = {}): SourcedThread => ({
  id, object: 'thread', agentId: 'ag_1', lead: 'ag_1', members: ['ag_1'], title: id, preview: '', origin: { platform: 'app', label: '' }, place: null, readOnly: false, continueUrl: null,
  waiting: false, activeTurn: null, archivedAt: null, archived: false, startedBy: null, status: null, seenAt: null, source: 'app', titleBy: 'auto', createdAt: '2026-12-01T08:00:00Z', updatedAt: new Date(Date.UTC(2026, 11, 1, 10, minutes)).toISOString(), ...extra,
})
const row = (id: string, minutes: number, status: RowStatus = null): Row => ({ thread: thread(id, minutes), status })

test('a status is needs you first, then working, then done', () => {
  assert.equal(rowStatus({ thread: { waiting: true, status: 'done' }, working: true }), 'needs')
  assert.equal(rowStatus({ thread: { waiting: false, status: 'needs' }, working: false }), 'needs')
  assert.equal(rowStatus({ thread: { waiting: false, status: 'done' }, working: true }), 'working')
  assert.equal(rowStatus({ thread: { waiting: false, status: 'working' }, working: false }), 'working')
  assert.equal(rowStatus({ thread: { waiting: false, status: 'done' }, working: false }), 'done')
  assert.equal(rowStatus({ thread: { waiting: false, status: null }, working: false }), null)
})

test('the sidebar orders needs you, then working, then newest, and shows 8 plus every thread that needs you', () => {
  const rows = [row('old', 1), row('busy', 2, 'working'), row('new', 30, 'done'), row('ask', 0, 'needs')]
  assert.deepEqual(shown({ rows }).rows.map((each) => each.thread.id), ['ask', 'busy', 'new', 'old'])
  const many = [...Array.from({ length: 10 }, (_, index) => row(`t${index}`, index)), ...Array.from({ length: 9 }, (_, index) => row(`n${index}`, index, 'needs'))]
  const picked = shown({ rows: many })
  assert.equal(picked.rows.length, 9)
  assert.ok(picked.rows.every((each) => each.status === 'needs'))
  assert.equal(picked.more, 10)
  assert.equal(needsCount(many), 9)
})

test('main threads stay out of the sidebar', () => {
  assert.deepEqual(sideThreads([thread('ag_1', 0), thread('th_1', 1)]).map((each) => each.id), ['th_1'])
})

test('show all groups by needs you, today and earlier', () => {
  const now = new Date(2026, 11, 1, 23, 0)
  const rows = [row('ask', 0, 'needs'), { thread: thread('old', 0, { updatedAt: '2026-11-20T10:00:00Z' }), status: null }, row('today', 5, 'done')]
  assert.deepEqual(groupsOf({ rows, now }).map((group) => [group.label, group.rows.map((each) => each.thread.id)]), [['Needs you', ['ask']], ['Today', ['today']], ['Earlier', ['old']]])
})
