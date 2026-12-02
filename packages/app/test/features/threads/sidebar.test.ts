import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clusterSpots, groupsOf, shownTitle, needsCount, rowStatus, settle, sideThreads, unread, type Row, type RowStatus } from '../../../src/features/threads/sidebar.ts'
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

test('finished threads you have seen settle at the bottom; anything working, waiting, finished unseen or with news stays up', () => {
  const seen = (id: string, minutes: number, extra: Partial<SourcedThread> = {}) => thread(id, minutes, { seenAt: new Date(Date.UTC(2026, 11, 1, 10, 30)).toISOString(), ...extra })
  const rows: Row[] = [
    { thread: seen('quiet', 1), status: null },
    { thread: seen('news', 40), status: null },
    { thread: seen('busy', 2), status: 'working' },
    { thread: seen('ask', 0, { waiting: true }), status: 'needs' },
    { thread: seen('fresh', 3, { status: 'done' }), status: 'done' },
  ]
  const { active, settled } = settle({ rows })
  assert.deepEqual(settle({ rows, keep: ['quiet'] }).settled, [])
  assert.deepEqual(active.map((row) => row.thread.id), ['ask', 'busy', 'news', 'fresh'])
  assert.deepEqual(settled.map((row) => row.thread.id), ['quiet'])
  assert.equal(unread(seen('news', 40)), true)
  assert.equal(unread(seen('quiet', 1)), false)
  assert.equal(needsCount(rows), 1)
})

test('main threads stay out of the sidebar', () => {
  assert.deepEqual(sideThreads([thread('ag_1', 0), thread('th_1', 1)]).map((each) => each.id), ['th_1'])
})

test('show all groups by needs you, today and earlier', () => {
  const now = new Date(2026, 11, 1, 23, 0)
  const rows = [row('ask', 0, 'needs'), { thread: thread('old', 0, { updatedAt: '2026-11-20T10:00:00Z' }), status: null }, row('today', 5, 'done')]
  assert.deepEqual(groupsOf({ rows, now }).map((group) => [group.label, group.rows.map((each) => each.thread.id)]), [['Needs you', ['ask']], ['Today', ['today']], ['Earlier', ['old']]])
})

test('several agents share one square: one face fills it, two sit on the diagonal, three or more pack into the corners', () => {
  const box = { box: 24 }
  assert.deepEqual(clusterSpots({ ...box, count: 1 }), [{ left: 0, top: 0, size: 24 }])
  assert.deepEqual(clusterSpots({ ...box, count: 2 }), [{ left: 0, top: 0, size: 19 }, { left: 12, top: 12, size: 12 }])
  assert.equal(clusterSpots({ ...box, count: 5 }).length, 2)
  assert.ok(clusterSpots({ ...box, count: 3 }).every((spot) => spot.left + spot.size <= 24 && spot.top + spot.size <= 24))
})

test('a title shows without the emoji or symbols it starts with', () => {
  assert.equal(shownTitle('🚨 Alert for "Web" down'), 'Alert for "Web" down')
  assert.equal(shownTitle('⚠️ Disk full'), 'Disk full')
  assert.equal(shownTitle('Q1 pricing 🚀'), 'Q1 pricing 🚀')
  assert.equal(shownTitle('🚨'), '🚨')
})

test('a finished thread settles by itself 5 minutes after its last activity, even unseen; one that needs you or works never does', () => {
  const at = Date.UTC(2026, 11, 1, 10, 0)
  const minutes = (count: number) => at + count * 60_000
  const done: Row = { thread: thread('done', 0, { status: 'done', seenAt: null }), status: 'done' }
  const ask: Row = { thread: thread('ask', 0, { waiting: true }), status: 'needs' }
  const busy: Row = { thread: thread('busy', 0), status: 'working' }
  const after = 5 * 60_000
  assert.deepEqual(settle({ rows: [done, ask, busy], now: minutes(3), after }).settled, [])
  assert.deepEqual(settle({ rows: [done, ask, busy], now: minutes(6), after }).settled.map((row) => row.thread.id), ['done'])
})

test('a thread whose last reply failed is marked failed, never settles and never counts as caught up', () => {
  assert.equal(rowStatus({ thread: { status: 'failed', waiting: false }, working: false }), 'failed')
  assert.equal(rowStatus({ thread: { status: 'failed', waiting: false }, working: true }), 'working')
  const { active, settled } = settle({ rows: [row('a', 600, 'failed')], after: 0 })
  assert.deepEqual([active.map((each) => each.thread.id), settled.length], [['a'], 0])
})

test('a thread whose agents were stopped stays up with the ones that need you, never in Settled', () => {
  assert.equal(rowStatus({ thread: { waiting: false, status: 'stopped' }, working: false }), 'stopped')
  const stopped = { thread: thread('stopped', 1, { status: 'stopped', seenAt: new Date(Date.UTC(2026, 11, 1, 10, 30)).toISOString() }), status: 'stopped' as const }
  assert.deepEqual(settle({ rows: [stopped], now: Date.UTC(2026, 11, 2), after: 60_000 }).settled, [])
})
