import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isValidElement, type ReactElement, type ReactNode } from 'react'
import { createServer } from 'vite'

type Props = { 'aria-label'?: string; onClick?: () => void; children?: ReactNode }

function all(node: ReactNode): ReactElement<Props>[] {
  if (Array.isArray(node)) return node.flatMap(all)
  if (!isValidElement<Props>(node)) return []
  return [node, ...all(node.props.children)]
}

function server() {
  const root = new URL('../../../../', import.meta.url).pathname
  return createServer({ root, configFile: false, resolve: { alias: { '@': `${root}src` } }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'silent' })
}

test('an agent row settles from its own Settle button, with no menu, and settling never opens the row', async () => {
  const vite = await server()
  try {
    const { Row } = await vite.ssrLoadModule('/src/features/threads/components/tracked-threads.tsx')
    const calls: string[] = []
    const row = { id: 'th_1', title: 'Verify the tracker', agentId: 'ag_1', mark: 'done', at: new Date().toISOString(), to: 'thread', working: false }
    const nodes = all(Row({ row, face: { id: 'ag_1', name: 'Hut' }, onOpen: () => calls.push('open'), onSettle: () => calls.push('settle') }))
    const labels = nodes.map((node) => node.props['aria-label']).filter(Boolean)
    assert.ok(labels.includes('Settle Verify the tracker'), labels.join(', '))
    assert.ok(!labels.some((label) => label?.startsWith('More')), labels.join(', '))
    const settle = nodes.find((node) => node.props['aria-label'] === 'Settle Verify the tracker')!
    settle.props.onClick?.()
    assert.deepEqual(calls, ['settle'])
  } finally {
    await vite.close()
  }
})

test('only direct, visible agent tasks contribute, with elapsed time from a matching running turn', async () => {
  const vite = await server()
  try {
    const { agentRows } = await vite.ssrLoadModule('/src/features/threads/components/tracked-threads.tsx')
    const now = Date.now()
    const at = new Date(now - 1000).toISOString()
    const task = { agentId: 'ag_1', mark: 'working', at, to: 'thread' }
    const turn = { agentId: 'ag_1', state: 'running', startedAt: at }
    const ids = ['active', 'coder', 'snoozed', 'settled', 'old', 'fresh', 'other', 'missing']
    const tracked = ids.map(id => ({ ...task, id, title: id, to: id === 'coder' ? 'claude' : 'thread',
      mark: ['old', 'fresh'].includes(id) ? 'done' : 'working', at: id === 'old' ? new Date(0).toISOString() : at }))
    const threads = [...ids.slice(0, -1), 'unrelated'].map((id, i) => ({
      createdAt: new Date(now - 10000 + i).toISOString(),
      id, agentId: 'ag_1', archived: id === 'settled', snoozedUntil: id === 'snoozed' ? at : null,
      turns: id === 'active' ? [turn] : id === 'other' ? [{ ...turn, agentId: 'ag_2' }] : [],
    }))
    const rows = agentRows(tracked, threads, now)
    assert.deepEqual(rows.map((row: { id: string }) => row.id), ['active', 'coder', 'fresh', 'other'])
    assert.equal(rows[0].started, now - 1000)
    assert.equal(rows[3].started, undefined)
    const reversed = agentRows(tracked.toReversed(), threads.toReversed(), now)
    assert.deepEqual(reversed, rows)
    assert.equal(agentRows(tracked, threads, now + 600_000).length, 3)

    // Waiting can take priority over a running status. Neither response alone may enable Settle.
    const waiting = { ...threads[0], turns: [], waiting: true, status: 'needs' }
    assert.equal(agentRows([tracked[0]], [waiting], now)[0].working, true)
    const needs = { ...tracked[0], mark: 'needs' }
    assert.equal(agentRows([needs], [{ ...waiting, activeTurn: 'msg_1' }], now)[0].working, true)
    assert.equal(agentRows([needs], [waiting], now)[0].working, false)
  } finally {
    await vite.close()
  }
})

test('a Claude Code or Codex run shows in the pill while it works and settles when it ends, though it is never in the thread list', async () => {
  const vite = await server()
  try {
    const { agentRows } = await vite.ssrLoadModule('/src/features/threads/components/tracked-threads.tsx')
    const now = Date.now()
    const at = new Date(now - 1000).toISOString()
    const run = { id: 'th_run', title: 'Fix the link', agentId: 'ag_1', at, to: 'codex' }
    const working = agentRows([{ ...run, mark: 'working' }], [], now)
    assert.deepEqual(working.map((row: { id: string; mark: string; working: boolean }) => [row.id, row.mark, row.working]), [['th_run', 'working', true]])
    const paused = agentRows([{ ...run, mark: 'needs' }], [], now)
    assert.deepEqual(paused.map((row: { mark: string; working: boolean }) => [row.mark, row.working]), [['needs', false]])
    assert.deepEqual(agentRows([{ ...run, to: 'thread', mark: 'working' }], [], now), [])
  } finally {
    await vite.close()
  }
})
