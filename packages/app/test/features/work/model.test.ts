import { test } from 'node:test'
import assert from 'node:assert/strict'
import { boardColumns, filterBoard, filterSearch, linkTip, readFilter, shownLinks, toggled, withProgress, type Work } from '../../../src/features/work/model.ts'
import type { Thread } from '@openhut/common/threads/thread.ts'

const NOW = Date.parse('2026-11-29T12:00:00Z')
const hoursAgo = (hours: number) => new Date(NOW - hours * 3_600_000).toISOString()

function work(id: string, patch: Partial<Work['progress']> & { agentId?: string; updatedAt?: string } = {}): Work {
  const { agentId = 'ag_1', updatedAt = hoursAgo(1), ...progress } = patch
  return { id, agentId, title: id, updatedAt, progress: { state: 'working', waitingOn: null, owner: null, steps: [], links: [], ...progress } } as Work
}

test('only threads with progress are work', () => {
  assert.deepEqual(withProgress([{ id: 'a', progress: null }, work('b')] as Thread[]).map((each) => each.id), ['b'])
})

test('every state is a column, newest first, even with nothing in it; done stays a week', () => {
  const threads = [work('a', { updatedAt: hoursAgo(5) }), work('b', { updatedAt: hoursAgo(2) }), work('c', { state: 'in_review' }), work('d', { state: 'done', updatedAt: hoursAgo(30) }), work('e', { state: 'done', updatedAt: hoursAgo(24 * 9) })]
  const columns = boardColumns({ threads, now: NOW })
  assert.deepEqual(columns.map((column) => [column.state, column.threads.map((each) => each.id)]), [['needs_you', []], ['working', ['b', 'a']], ['in_review', ['c']], ['done', ['d']]])
  assert.deepEqual(boardColumns({ threads: [], now: NOW }).map((column) => column.state), ['needs_you', 'working', 'in_review', 'done'])
})

test('the filter reads and writes the URL, and narrows by agent and status', () => {
  const filter = readFilter('?status=needs_you,bogus&agent=ag_2')
  assert.deepEqual(filter, { status: ['needs_you'], agent: ['ag_2'] })
  assert.equal(filterSearch(filter), '?status=needs_you&agent=ag_2')
  assert.equal(filterSearch({ status: [], agent: [] }), '')
  assert.deepEqual(toggled({ list: ['a'], value: 'a' }), [])
  const shown = filterBoard({ threads: [work('x', { state: 'needs_you', agentId: 'ag_2' }), work('y', { state: 'needs_you' })], filter, now: NOW })
  assert.deepEqual(shown.map((column) => column.threads.map((each) => each.id)), [['x']])
})

test('a link says its state, and a PR its checks while open', () => {
  const pr = { url: 'https://github.com/acme/app/pull/815', kind: 'pr' as const, label: '#815', title: null, state: 'open', checks: 'failing' as const }
  assert.equal(linkTip(pr), '#815 · Open · Checks failing')
  assert.equal(linkTip({ ...pr, state: 'merged', checks: null }), '#815 · Merged')
  assert.equal(linkTip({ url: 'https://linear.app/acme/issue/AP-1', kind: 'issue', label: 'AP-1', title: 'Fix it', state: 'Todo', checks: null }), 'AP-1 · Fix it · Todo')
})

test('a card shows up to three links, else two and a count', () => {
  const link = (label: string) => ({ url: label, kind: 'pr' as const, label, title: null, state: 'open', checks: null })
  assert.deepEqual(shownLinks([link('a'), link('b'), link('c')]), { shown: [link('a'), link('b'), link('c')], more: 0 })
  assert.deepEqual(shownLinks([link('a'), link('b'), link('c'), link('d')]), { shown: [link('a'), link('b')], more: 2 })
})
