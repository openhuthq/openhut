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

test('the card keeps working state, omits coder runs and only offers owned threads for Reopen', async () => {
  const vite = await server()
  try {
    const { botThreads } = await vite.ssrLoadModule('/src/features/threads/components/threads-card.tsx')
    const { rowStatus } = await vite.ssrLoadModule('/src/features/threads/thread-row.ts')
    const now = new Date().toISOString()
    const thread = (id: string, extra = {}) => ({ id, agentId: 'a', lead: 'a', members: ['a'], title: id, turns: [], activeTurn: null, status: 'done', waiting: false, archived: false, snoozedUntil: null, createdAt: now, updatedAt: now, ...extra })
    const tracked = [{ id: 'th_run', title: 'th_run', agentId: 'a', mark: 'working', at: now, to: 'claude' }]
    const rows = botThreads({ threads: [thread('th_parent', { activeWork: true, status: 'working' }), thread('th_run')], botId: 'a', tracked })
    assert.deepEqual(rows.map((row: { id: string }) => row.id), ['th_parent'])
    assert.equal(rowStatus({ thread: rows[0], working: false }), 'working')
    const shared = thread('shared', { agentId: 'b', lead: 'b' })
    const archive = [shared, thread('own'), thread('other-lead', { lead: 'b' }), thread('th_run')]
    const past = botThreads({ threads: archive.map(row => ({ ...row, archived: true })), botId: 'a', tracked })
    assert.deepEqual(past.map((row: { id: string }) => row.id), ['own'], 'only the owner can reopen a settled thread')
    assert.deepEqual(botThreads({ threads: [shared], botId: 'a', tracked }), [shared])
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
      const tree = ThreadsList({ botId: 'a', threadId: 'a', list: { rows, snoozed: [], tracked: [] }, enlarged: false })
      // Inspect the links and actions without mounting the router-dependent snooze menu.
      return all(tree).flatMap(({ type, props }) => {
        if (!('row' in props) || typeof type !== 'function') return []
        const line = (type as (props: Props) => ReactElement<Props>)(props)
        const rendered = (line.type as (props: Props) => ReactElement<Props>)(line.props)
        assert.match(rendered.props.className!, /phone:h-11/)
        assert.match(rendered.props.className!, /overflow-clip/, 'extended button hits stop at the row boundary')
        return all(rendered).filter(node => node.props['aria-label'] || 'data-thread-id' in node.props)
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

test('a slow drag cancels the very first long press on a thread link', async (t) => {
  const vite = await server()
  try {
    const { LongPressMenu } = await vite.ssrLoadModule('/src/components/ui/dropdown-menu.tsx')
    const { ThreadMenu } = await vite.ssrLoadModule('/src/features/threads/components/thread-list.tsx')
    t.mock.timers.enable({ apis: ['setTimeout'] })
    function Probe() {
      const row = ThreadMenu({ thread: { title: 'Review' }, children: createElement('a') })
      const menu = all(row).find(node => node.type === LongPressMenu)!
      const link = LongPressMenu(menu.props).props
      const start = { pointerType: 'touch', isPrimary: true, pointerId: 7, clientX: 60, clientY: 100 }
      link.onPointerDownCapture(start)
      link.onTouchStart({ touches: [start] })
      link.onPointerMoveCapture({ ...start, clientY: 92 })
      link.onPointerMoveCapture(start)
      t.mock.timers.tick(550)
      let prevented = false
      link.onClickCapture({ detail: 1, preventDefault: () => { prevented = true } })
      assert.ok(prevented)
      return null
    }
    renderToStaticMarkup(createElement(Probe))
  } finally {
    t.mock.timers.reset()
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
