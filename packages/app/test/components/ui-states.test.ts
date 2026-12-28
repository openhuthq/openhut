import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createServer } from 'vite'

test('pending answers keep their labels, long attachments keep removal and missing photos keep their slot', async () => {
  const root = new URL('../../', import.meta.url).pathname
  const vite = await createServer({ root, configFile: false, resolve: { alias: { '@': `${root}src` } }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'silent' })
  const client = new QueryClient()
  try {
    const { Option } = await vite.ssrLoadModule('/src/components/request-card.tsx')
    const { FileChip } = await vite.ssrLoadModule('/src/features/threads/components/file-drop.tsx')
    const { PersonFace } = await vite.ssrLoadModule('/src/components/person-face.tsx')
    const { ErrorNote } = await vite.ssrLoadModule('/src/components/error-note.tsx')
    const render = (component: ComponentType, props: object) => renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(component, props)))
    const label = 'Send the revised agreement to the project group'
    for (const busy of [false, true]) {
      const row = render(Option, { label, busy, recommended: true, hint: 'Check the file first' })
      assert.ok(row.includes(label))
      assert.ok(row.includes('Recommended'))
      assert.ok(row.includes(`aria-busy="${busy}"`))
    }
    const name = 'Q3 Board Deck — FINAL (revised) v12 [approved by legal].pdf'
    for (const busy of [false, true]) {
      const file = render(FileChip, { busy, name, image: false, onRemove: () => undefined })
      assert.ok(file.includes(`aria-label="Remove ${name}"`))
      assert.ok(file.includes('phone:pr-12'))
      assert.ok(file.includes('phone:size-11'))
    }
    for (const name of ['王秀英', 'نور الهدى', 'Đặng Thị Ngọc Hân', 'J', '👩🏽‍💻 Priya']) {
      const face = render(PersonFace, { name, email: 'person@example.test', size: 36 })
      assert.ok(face.includes(`aria-label="${name}"`))
      assert.match(face, /width:36px;height:36px/)
      assert.doesNotMatch(face, /<img|�/)
    }
    const message = 'https://example.test/workspaces/acme/projects/q3-launch/docs/9f8e7d6c5b4a?tab=comments'
    const error = render(ErrorNote, { message })
    assert.ok(error.includes(message))
    assert.ok(error.includes('wrap-anywhere'))
  } finally {
    client.clear()
    await vite.close()
  }
})

test('unified split panel glides outer width with fixed inner content, keeps resize live and releases split in full mode', async () => {
  const root = new URL('../../', import.meta.url).pathname
  const vite = await createServer({ root, configFile: false, resolve: { alias: { '@': root + 'src' } }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'silent' })
  try {
    const { SplitPane } = await vite.ssrLoadModule('/src/components/split-panel.tsx')
    const render = (closing: boolean, total = 1166, dragging = false, full = false) => renderToStaticMarkup(createElement(SplitPane, {
      split: { total, fraction: 0.5, dragging, handlers: () => ({}) }, label: 'Preview', full, closing, children: () => 'Content',
    }))
    for (const closing of [false, true, false, true, false]) {
      const html = render(closing)
      assert.match(html, /--pw:583px/)
      assert.match(html, /transition-\[width\]/)
      assert.match(html, /transition-\[transform,opacity\]/)
      assert.equal(html.includes('inert=""'), closing)
      assert.equal(html.includes('duration-150'), closing)
      assert.equal(/(?:^|[\s"])w-0(?=["\s])/.test(html), closing)
      assert.ok(html.includes('w-(--pw)'))
    }
    const drag = render(false, 1050, true)
    assert.match(drag, /--pw:525px/)
    assert.doesNotMatch(drag, /transition-\[width\]/)
    assert.doesNotMatch(drag, /transition-\[transform,opacity\]/)
    for (const full of [true, false]) for (const closing of [false, true, false]) {
      const html = render(closing, 1050, false, full)
      assert.equal(html.includes('w-(--pw)'), !full)
      assert.equal(html.includes('transition-[width]'), !full)
      assert.equal(html.includes('inert=""'), closing)
    }
  } finally {
    await vite.close()
  }
})

test('exit copies have no active identifiers or field values, Work errors stay in the header', async () => {
  const root = new URL('../../', import.meta.url).pathname
  const vite = await createServer({ root, configFile: false, resolve: { alias: { '@': root + 'src' } }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'silent' })
  try {
    const { prepareExit } = await vite.ssrLoadModule('/src/components/ui/dialog.tsx')
    const node = (names: string[], field = false) => {
      const attrs = new Map(names.map(name => [name, 'fixture']))
      return {
        attrs, getAttributeNames: () => [...attrs.keys()], removeAttribute: (name: string) => attrs.delete(name),
        setAttribute: (name: string, value: string) => attrs.set(name, value),
        matches: () => field, value: 'sample', textContent: 'sample',
      }
    }
    const input = node(['id', 'role', 'aria-controls', 'name', 'form', 'value', 'autofocus'], true)
    const label = node(['id', 'for', 'aria-labelledby', 'data-back', 'data-popup-open'])
    let removed = false
    const ghost = { ...node(['id', 'aria-modal', 'role']), dataset: {}, inert: false,
      querySelectorAll: (selector: string) => selector === '*' ? [input, label] : [{ remove() { removed = true } }] }
    assert.deepEqual(prepareExit(ghost), [input, label])
    assert.ok(removed && ghost.inert)
    assert.deepEqual([...ghost.attrs], [['aria-hidden', 'true']])
    assert.equal(input.attrs.size + label.attrs.size, 0)
    assert.equal(input.value + input.textContent, '')

    const { BoardView } = await vite.ssrLoadModule('/src/features/work/board.tsx')
    const render = (work: object, roster: object) => renderToStaticMarkup(createElement(BoardView, {
      work, roster, filter: { status: ['working'], agent: [] },
    }))
    const pending = { isPending: true }
    const loaded = { data: [{ id: 'one', agentId: 'absent', progress: { state: 'working' } }] }
    const error = { error: new Error('Try later') }
    assert.match(render(pending, pending), /Loading work/)
    assert.match(render(loaded, pending), /Loading work/)
    for (const html of [render(error, pending), render(loaded, error), render({ ...error, isFetching: true }, pending)]) {
      assert.match(html, /<header class="[^"]*h-\[44px\][^"]*".*Try later.*Try again.*<\/header><div[^>]*><section aria-label="Working"/)
      assert.doesNotMatch(html, /No one’s working/)
    }
    assert.match(render(loaded, error), /Bot unavailable/)
    assert.match(render(loaded, { data: [] }), /Bot unavailable/)
  } finally {
    await vite.close()
  }
})

test('Work cards and paused task links open dialogs on the filtered board', async () => {
  const root = new URL('../../', import.meta.url).pathname
  const vite = await createServer({ root, configFile: false, resolve: { alias: { '@': root + 'src' } }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'silent' })
  const client = new QueryClient()
  try {
    const { BoardView } = await vite.ssrLoadModule('/src/features/work/board.tsx')
    const data = ['working', 'blocked'].map(state => ({
      id: 'th_' + state, agentId: 'ag_1', title: state, updatedAt: new Date().toISOString(), progress: { state, steps: [], links: [] },
    }))
    const board = createElement(BoardView, {
      work: { data }, roster: { data: [{ id: 'ag_1', name: 'Support', instructions: '' }] },
      filter: { status: ['working', 'blocked'], agent: ['ag_1'] },
    })
    const html = renderToStaticMarkup(createElement(QueryClientProvider, { client }, board))
    for (const task of data) assert.ok(html.includes('href="/work?status=working,blocked&amp;agent=ag_1&amp;task=' + task.id + '" aria-haspopup="dialog"'))
    assert.doesNotMatch(html, /href="\/bots\//)
  } finally {
    client.clear()
    await vite.close()
  }
})
