import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { createServer } from 'vite'

test('only the bot\'s own chat has a message box', async () => {
  const react = createRequire(import.meta.url)('react')
  const useStore = react.useSyncExternalStore
  react.useSyncExternalStore = (subscribe: unknown, read: unknown) => useStore(subscribe, read, read)
  Object.assign(globalThis, { location: { search: '' }, matchMedia: () => ({ matches: false }), innerHeight: 800 })
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { QueryClientProvider } = await import('@tanstack/react-query')
  const root = new URL('../../../../', import.meta.url).pathname
  const vite = await createServer({
    root, configFile: false, resolve: { alias: { '@': root + 'src' } },
    server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', logLevel: 'silent',
  })
  const { client } = await vite.ssrLoadModule('/src/db/client.ts')
  try {
    const { Chat } = await vite.ssrLoadModule('/src/features/threads/components/chat.tsx')
    const bot = { id: 'ops', name: 'Ops', instructions: '', status: 'running' }
    const thread = {
      id: 'ops', agentId: 'ops', lead: 'ops', members: ['ops'], title: 'Ops', root: null, readOnly: false, archived: false, activeTurn: null, turns: [], ends: [],
      progress: null, source: 'app', createdAt: '2026-12-01T08:00:00Z', updatedAt: '2026-12-01T08:00:00Z', messages: [], tasks: [],
    }
    client.setQueryData(['asks', 'ops'], [])
    client.setQueryData(['threads', 'open'], [])
    client.setQueryData(['bots', 'all'], [bot])
    const asks = { Cards: () => null, Pending: () => null }
    const render = (threadId: string): string => renderToStaticMarkup(react.createElement(QueryClientProvider, { client }, react.createElement(Chat, { bot, threadId, asks })))
    const boxes = (change: { id: string }, saved = true) => {
      client.setQueryData(['thread', change.id], saved ? { ...thread, ...change } : undefined)
      const html = render(change.id)
      return [/<textarea/.test(html), /composer-dock/.test(html)]
    }
    assert.deepEqual(boxes({ id: 'ops' }), [true, true])
    const said = [{ id: 'm1', role: 'user', parts: [{ type: 'text', text: 'Fix it' }] }, { id: 'm2', role: 'assistant', metadata: { agentId: 'ops' }, parts: [{ type: 'text', text: 'On it' }] }]
    client.setQueryData(['thread', 'run'], { ...thread, id: 'run', parentId: 'ops', messages: said, progress: { steps: [{ text: 'Find it', done: false }], links: [] } })
    const run = render('run')
    assert.match(run, /aria-label="Plan"/)
    assert.doesNotMatch(run, /38px/, 'a task has one speaker, so nothing makes room for a face')
    assert.ok(run.indexOf('data-line') > run.indexOf('aria-label="Plan"'), 'the live line comes last')
    assert.deepEqual(boxes({ id: 'th_saved', archived: true }), [false, false])
    assert.deepEqual(boxes({ id: 'th_task', root: 'q1' }), [false, false])
    assert.deepEqual(boxes({ id: 'th_loading' }, false), [false, false])
  } finally {
    client.clear()
    await vite.close()
  }
})
