import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { shownTitle, unread } from '../../../src/features/threads/thread-row.ts'
import type { SourcedThread } from '../../../src/lib/places.ts'

const thread = (id: string, minutes: number, extra: Partial<SourcedThread> = {}): SourcedThread => ({
  id, object: 'thread', agentId: 'ag_1', lead: 'ag_1', members: ['ag_1'], title: id, preview: '', origin: { platform: 'app', label: '' }, place: null, readOnly: false, continueUrl: null,
  waiting: false, activeTurn: null, archivedAt: null, archived: false, startedBy: null, status: null, seenAt: null, source: 'app', createdAt: '2026-12-01T08:00:00Z', updatedAt: new Date(Date.UTC(2026, 11, 1, 10, minutes)).toISOString(), ...extra,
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
})

test('a bot row puts its unread dot at the right edge, clear of the working arc on the face', () => {
  const row = readFileSync(new URL('../../../src/app/layout/sidebar-row.tsx', import.meta.url), 'utf8')
  assert.match(row, /\{unread && <UnreadDot className="ml-auto /)
})
