import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { clusterSpots, shownTitle, rowStatus, unread, type Row, type RowStatus } from '../../../src/features/threads/thread-row.ts'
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

test('several bots share one square: one face fills it, two sit on the diagonal, three or more pack into the corners', () => {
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

test('a bot row puts its unread dot at the right edge, clear of the working arc on the face', () => {
  const row = readFileSync(new URL('../../../src/app/layout/sidebar-row.tsx', import.meta.url), 'utf8')
  assert.match(row, /\{unread && <UnreadDot className="ml-auto" \/>\}/)
})
