import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { clusterSpots, groupsOf, repliedAt, shownTitle, rowStatus, sideThreads, unread, type Row, type RowStatus } from '../../../src/features/threads/sidebar.ts'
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

test('main threads stay out of the sidebar', () => {
  assert.deepEqual(sideThreads([thread('ag_1', 0), thread('th_1', 1)]).map((each) => each.id), ['th_1'])
})

test('show all groups by needs you, in review, working and finished, so it matches the badge', () => {
  const progress = (state: 'needs_you' | 'working' | 'in_review' | 'done') => ({ state, waitingOn: null, owner: null, steps: [], links: [] })
  const rows: Row[] = [
    { thread: thread('later', 6, { snoozedUntil: '2099-01-01T09:00:00Z' }), status: 'working' },
    row('ask', 0, 'needs'), row('busy', 1, 'working'), row('done', 2, 'done'), row('quiet', 3),
    { thread: thread('paused', 4, { progress: progress('needs_you') }), status: null },
    { thread: thread('review', 5, { progress: progress('in_review') }), status: null },
    { thread: thread('merged', 6, { progress: progress('done') }), status: null },
  ]
  assert.deepEqual(groupsOf({ rows }).map((group) => [group.label, group.rows.map((each) => each.thread.id)]), [['Needs you', ['ask', 'paused']], ['In review', ['review']], ['Working', ['busy']], ['Finished', ['merged', 'quiet', 'done']]])
  assert.deepEqual(groupsOf({ rows: [row('quiet', 3)] }).map((group) => group.label), ['Finished'])
})

test('failed and stopped threads stay out of Settle all finished', () => {
  const rows = [row('failed', 1, 'failed'), row('stopped', 2, 'stopped'), row('done', 3, 'done')]
  assert.deepEqual(groupsOf({ rows }).map(({ label, rows }) => [label, rows.map(({ thread }) => thread.id)]), [
    ['Needs you', ['stopped', 'failed']], ['Finished', ['done']],
  ])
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

test('unread is news after you last looked, or anything that finished or waits on you', () => {
  const seen = (id: string, minutes: number, extra: Partial<SourcedThread> = {}) => thread(id, minutes, { seenAt: new Date(Date.UTC(2026, 11, 1, 10, 30)).toISOString(), ...extra })
  assert.equal(unread(seen('news', 40)), true)
  assert.equal(unread(seen('quiet', 1)), false)
  assert.equal(unread(seen('ask', 1, { waiting: true })), true)
  assert.equal(rowStatus({ thread: { status: 'failed', waiting: false }, working: false }), 'failed')
  assert.equal(rowStatus({ thread: { waiting: false, status: 'stopped' }, working: false }), 'stopped')
})

test('a thread sorts by its newest agent reply, not by your own message', () => {
  const end = (at: string) => ({ agentId: 'ag_1', outcome: 'answered' as const, at, failedInARow: 0 })
  assert.equal(repliedAt({ createdAt: '2026-12-01T08:00:00Z', ends: [] }), '2026-12-01T08:00:00Z')
  assert.equal(repliedAt({ createdAt: '2026-12-01T08:00:00Z', ends: [end('2026-12-01T09:00:00Z'), end('2026-12-01T08:30:00Z')] }), '2026-12-01T09:00:00Z')
})

test('an agent row puts its unread dot at the right edge, clear of the working arc on the face', () => {
  const row = readFileSync(new URL('../../../src/components/sidebar-row.tsx', import.meta.url), 'utf8')
  assert.match(row, /\{unread && <UnreadDot className="ml-auto" \/>\}/)
})
