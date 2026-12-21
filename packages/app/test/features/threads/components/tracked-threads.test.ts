import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { createServer } from 'vite'

type Props = { className?: string; 'aria-label'?: string; onClick?: () => void; children?: ReactNode }

function all(node: ReactNode): ReactElement<Props>[] {
  if (Array.isArray(node)) return node.flatMap(all)
  if (!isValidElement<Props>(node)) return []
  return [node, ...all(node.props.children)]
}

function server() {
  const root = new URL('../../../../', import.meta.url).pathname
  return createServer({ root, configFile: false, resolve: { alias: { '@': `${root}src` } }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'silent' })
}

test('a bot row settles from its own Settle button, with no menu, and settling never opens the row', async () => {
  const vite = await server()
  try {
    const { Row } = await vite.ssrLoadModule('/src/features/threads/components/tracked-threads.tsx')
    const calls: string[] = []
    const botId = 'ag_1'
    const row = { thread: { id: 'th_1', agentId: botId }, id: 'th_1', title: 'Verify the tracker', agentId: 'ag_1', mark: 'done', at: new Date().toISOString(), to: 'thread', working: false }
    const nodes = all(Row({ botId, row, face: { id: 'ag_1', name: 'Hut' }, onOpen: () => calls.push('open'), onSettle: () => calls.push('settle') }))
    assert.match(nodes[0].props.className!, /hover:bg-hover/)
    assert.match(nodes[0].props.className!, /active:bg-mid/)
    const labels = nodes.map((node) => node.props['aria-label']).filter(Boolean)
    assert.ok(labels.includes('Settle Verify the tracker'), labels.join(', '))
    assert.ok(!labels.some((label) => label?.startsWith('More')), labels.join(', '))
    const settle = nodes.find((node) => node.props['aria-label'] === 'Settle Verify the tracker')!
    settle.props.onClick?.()
    assert.deepEqual(calls, ['settle'])
    for (const started of [Date.now(), undefined]) {
      const working = all(Row({ botId, row: { ...row, working: true, mark: 'working', started } }))
      const main = working.find(node => node.props['aria-label'] === 'Verify the tracker: Working')
      assert.ok(main)
      assert.equal(main.props.className, nodes.find(node => node.props['aria-label'] === 'Verify the tracker: Done')?.props.className)
      assert.ok(!main.props.className?.includes('col-span'))
      assert.match(working[0].props.className!, /grid-cols-\[minmax\(0,1fr\)_4rem\]/)
      assert.ok(!working.some(node => node.props['aria-label']?.startsWith('Settle ')))
    }
  } finally {
    await vite.close()
  }
})

test('only direct, visible bot tasks contribute, with elapsed time from a matching running turn', async () => {
  const vite = await server()
  try {
    const { botRows } = await vite.ssrLoadModule('/src/features/threads/components/tracked-threads.tsx')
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
    const rows = botRows(tracked, threads, now)
    assert.deepEqual(rows.map((row: { id: string }) => row.id), ['active', 'coder', 'fresh', 'other'])
    assert.equal(rows[0].started, now - 1000)
    assert.equal(rows[3].started, undefined)
    const reversed = botRows(tracked.toReversed(), threads.toReversed(), now)
    assert.deepEqual(reversed, rows)
    assert.equal(botRows(tracked, threads, now + 600_000).length, 3)

    // Waiting can take priority over a running status. Neither response alone may enable Settle.
    const waiting = { ...threads[0], turns: [], waiting: true, status: 'needs' }
    assert.equal(botRows([tracked[0]], [waiting], now)[0].working, true)
    const needs = { ...tracked[0], mark: 'needs' }
    assert.equal(botRows([needs], [{ ...waiting, activeTurn: 'msg_1' }], now)[0].working, true)
    assert.equal(botRows([needs], [waiting], now)[0].working, false)
  } finally {
    await vite.close()
  }
})

test('coder runs and other bots’ tasks stay openable with status and never offer Settle', async () => {
  const vite = await server()
  try {
    const { botRows, Row } = await vite.ssrLoadModule('/src/features/threads/components/tracked-threads.tsx')
    const now = Date.now()
    const at = new Date(now - 1000).toISOString()
    const run = { id: 'th_run', title: 'Fix the link', agentId: 'ag_1', at, to: 'codex' }
    for (const to of ['codex', 'claude', 'gemini', 'thread']) {
      for (const mark of ['needs', 'done']) {
        const task = { ...run, to, mark, agentId: to === 'thread' ? 'ag_2' : run.agentId }
        const cached = { ...task, createdAt: at, turns: [] }
        for (const threads of to === 'thread' ? [[cached]] : [[], [cached]]) {
          const [row] = botRows([task], threads, now)
          let opened = false
          const nodes = all(Row({ botId: 'ag_1', row, onOpen: () => { opened = true } }))
          const labels = nodes.filter(node => node.props['aria-label'])
          assert.deepEqual(labels.map(node => node.props['aria-label']), ['Fix the link: ' + (mark === 'needs' ? 'Needs you' : 'Done')])
          labels[0].props.onClick?.()
          assert.ok(opened)
        }
      }
    }
    const working = botRows([{ ...run, mark: 'working' }], [], now)
    assert.deepEqual(working.map((row: { id: string; mark: string; working: boolean }) => [row.id, row.mark, row.working]), [['th_run', 'working', true]])
    const busy = JSON.parse(JSON.stringify({ ...run, mark: 'needs', activeWork: true }))
    assert.equal(botRows([busy], [], now)[0].working, true)
    const paused = botRows([{ ...run, mark: 'needs' }], [], now)
    assert.deepEqual(paused.map((row: { mark: string; working: boolean }) => [row.mark, row.working]), [['needs', false]])
    assert.deepEqual(botRows([{ ...run, to: 'thread', mark: 'working' }], [], now), [])
  } finally {
    await vite.close()
  }
})

test('the popover keeps shared threads openable but only offers Settle on owned threads', async () => {
  const vite = await server()
  try {
    const { ThreadsList } = await vite.ssrLoadModule('/src/features/threads/components/threads-card.tsx')
    const rows = ['own', 'shared'].map(id => ({
      status: 'done',
      thread: { id, title: id, agentId: id === 'own' ? 'a' : 'b', members: ['a'], updatedAt: new Date().toISOString(), turns: [] },
    }))
    function Probe() {
      const tree = ThreadsList({ botId: 'a', threadId: 'a', list: { rows } })
      // Inspect the links and actions without mounting the router-dependent snooze menu.
      return all(tree).flatMap(({ type, props }) => {
        if (!('row' in props) || typeof type !== 'function') return []
        return all((type as (props: Props) => ReactNode)(props)).filter(node => node.props['aria-label'] || 'data-thread-id' in node.props)
      })
    }
    const client = new QueryClient({ defaultOptions: { queries: { queryFn: () => [] } } })
    const html = renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(Probe)))
    assert.match(html, /data-thread-id="shared"/)
    assert.match(html, /aria-label="Settle own"/)
    assert.doesNotMatch(html, /aria-label="Settle shared"/)
  } finally {
    await vite.close()
  }
})

test('open Bots viewport restores a surviving key before paint without scrolling the chat', async () => {
  const vite = await server()
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document')
  try {
    const { ThreadViewport } = await vite.ssrLoadModule('/src/features/threads/components/thread-viewport.tsx')
    const body = {}
    const doc = { body, activeElement: body }
    Object.assign(globalThis, { document: doc })
    const ids = Array.from({ length: 30 }, (_, i) => String(i))
    const spacer = { style: { height: '' } }
    let feedback = 0
    const tail = { style: { height: '' }, getBoundingClientRect: (): { top: number } => ({
      top: 105 + feedback + order.length * 44 + (parseFloat(spacer.style.height) || 0) - card.scrollTop,
    }) }
    let order: string[] = []
    const card = {
      clientHeight: 186, position: 0,
      get scrollTop(): number { return Math.min(this.position, this.scrollHeight - this.clientHeight) },
      set scrollTop(value: number) { this.position = Math.min(value, this.scrollHeight - this.clientHeight) },
      get scrollHeight() { return Math.max(this.clientHeight, feedback + order.length * 44 + 10 + (parseFloat(tail.style.height) || 0) + (parseFloat(spacer.style.height) || 0)) },
      contains: (node: unknown) => node !== body,
      getBoundingClientRect: () => ({ top: 100, bottom: 286 }),
      querySelector: (selector: string) => selector === '[data-bot-tail]' ? tail : spacer,
      querySelectorAll: () => order.map(id => nodes.get(id)),
    }
    const nodes = new Map(ids.map(id => [id, {
      dataset: { threadId: id },
      getBoundingClientRect() {
        const top = 105 + (parseFloat(spacer.style.height) || 0) + order.indexOf(id) * 44 - card.scrollTop
        return { top, bottom: top + 44, height: 44 }
      },
      closest(selector: string) { return selector === '[data-bot-row]' ? this : null },
      getAttribute: () => id,
      focus() { doc.activeElement = this },
    }]))
    const replace = (next: string[], pressed?: string, dialog = false) => {
      const props = { ids: next, card: dialog ? undefined : { current: card }, pressed: { current: pressed && nodes.get(pressed) } }
      const view = new ThreadViewport(props)
      if (dialog) view.start.current = { parentElement: card }
      const snapshot = view.getSnapshotBeforeUpdate({ ...props, ids: order })
      if (!next.some(id => nodes.get(id) === doc.activeElement)) doc.activeElement = body
      order = next
      view.componentDidUpdate(null, null, snapshot)
    }
    const y = (id: string) => nodes.get(id)!.getBoundingClientRect().top
    order = ids.slice(0, 4)
    replace(order.slice(1))
    assert.equal(y('1'), 149)
    replace(ids)
    assert.equal(y('1'), 149)
    replace(['0'])
    assert.equal(y('0'), 105)
    order = ids
    replace(ids.slice(1), '2')
    assert.equal(y('2'), 193)
    replace(ids)
    card.scrollTop = card.scrollHeight - card.clientHeight
    const bottom = y('28')
    replace(ids.slice(0, -1), '28')
    assert.equal(y('28'), bottom)
    assert.equal(tail.style.height, '44px')
    assert.equal(card.scrollTop, card.scrollHeight - card.clientHeight)
    replace(ids)
    assert.equal(tail.style.height, '')
    card.scrollTop = 12
    const clipped = y('0')
    replace(['0'])
    assert.equal(card.scrollTop, 12)
    assert.equal(y('0'), clipped)
    assert.equal(tail.style.height, '144px')
    feedback = 56
    replace(['0'])
    assert.equal(y('0'), clipped)
    feedback = 0
    replace(ids)
    card.scrollTop = 407
    const before = y('11')
    replace(ids.filter(id => id !== '10'), '11')
    assert.equal(y('11'), before)
    replace(order.filter(id => id !== '8'), undefined, true)
    assert.equal(y('11'), before)
    doc.activeElement = nodes.get('11')!
    replace(order.filter(id => id !== '9'))
    assert.equal(y('11'), before)
    replace(order.filter(id => id !== '11'))
    assert.notEqual(doc.activeElement, body)
    assert.notEqual(doc.activeElement, nodes.get('11'))
  } finally {
    if (original) Object.defineProperty(globalThis, 'document', original)
    else Reflect.deleteProperty(globalThis, 'document')
    await vite.close()
  }
})
