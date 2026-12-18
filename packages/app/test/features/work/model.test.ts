import { test } from 'node:test'
import assert from 'node:assert/strict'
import { boardColumns, filterBoard, filterSearch, linkTip, phoneGroups, readFilter, shownLinks, toggled, unmatched, withProgress, type Work } from '../../../src/features/work/model.ts'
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

test('settled and snoozed threads stay off the board', () => {
  const settled = { ...work('s', { state: 'needs_you' }), archived: true }
  assert.deepEqual(boardColumns({ threads: [settled, { ...work('later'), snoozedUntil: '2099-01-01T09:00:00Z' }, work('w')], now: NOW }).map((column) => [column.label, column.threads.map((each) => each.id)]), [['Needs you', []], ['Working', ['w']], ['In review', []], ['Finished', []]])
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

test('the phone hides empty groups, folds Finished only beside other work, and keeps the status filter', () => {
  const groups = (threads: Work[], status: Work['progress']['state'][] = []) => phoneGroups(filterBoard({ threads, filter: { status, agent: [] }, now: NOW })).map(({ column, open }) => [column.state, open])
  const threads = [work('w'), work('d', { state: 'done' })]
  assert.deepEqual(groups(threads), [['working', true], ['done', false]])
  assert.deepEqual(groups([work('d', { state: 'done' })]), [['done', true]])
  assert.deepEqual(groups(threads, ['done']), [['done', true]])
  assert.deepEqual(groups(threads, ['working', 'in_review']), [['working', true]])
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

test('only active filters with no visible work offer recovery', () => {
  const threads = [work('x'), work('old', { state: 'done', updatedAt: hoursAgo(8 * 24) })]
  function noMatches(search: string, rows = threads) {
    const filter = readFilter(search)
    return unmatched({ filter, columns: filterBoard({ threads: rows, filter, now: NOW }) })
  }
  assert.equal(noMatches('?agent=missing'), true)
  assert.equal(noMatches('?agent=ag_1&status=needs_you'), true)
  assert.equal(noMatches('?status=done'), true)
  assert.equal(noMatches('?agent=missing,ag_1'), false)
  assert.equal(noMatches('?status=working'), false)
  assert.equal(noMatches('', []), false)
  assert.equal(noMatches('?status=unknown', []), false)
})
