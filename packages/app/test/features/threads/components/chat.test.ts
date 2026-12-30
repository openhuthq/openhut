import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { createServer } from 'vite'

test('one card per question at its newest message, a line per day, an empty reply says why it is empty, and a picked message is still picked on return', async (t) => {
  const react = createRequire(import.meta.url)('react')
  const useStore = react.useSyncExternalStore
  react.useSyncExternalStore = (subscribe: unknown, read: unknown) => useStore(subscribe, read, read)
  Object.assign(globalThis, { location: { search: '' }, matchMedia: () => ({ matches: false }), innerHeight: 8000 })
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
    await t.test('the header link opens General for the named bot', async () => {
      const { PanelButton } = await vite.ssrLoadModule('/src/features/threads/components/thread-head.tsx')
      const { routeOf } = await vite.ssrLoadModule('/src/app/routes.ts')
      for (const current of [bot, { ...bot, id: 'sales', name: 'Sales' }]) {
        const html = renderToStaticMarkup(react.createElement(PanelButton, { bot: current }))
        assert.ok(html.includes(`aria-label="Open ${current.name}’s settings"`))
        const href = /<a [^>]*href="([^"]+)"/.exec(html)?.[1]
        assert.ok(href)
        assert.deepEqual(routeOf(href), { page: 'bot', botId: current.id, dialog: 'setup', detail: 'general' })
      }
    })
    const idAt = (day: number, minute: number) => `msg_${new Date(2026, 11, day, 9, minute).getTime().toString(36).padStart(9, '0')}`
    const text = (words: string) => ({ type: 'text', text: words })
    const messages = [
      { id: idAt(1, 0), role: 'user', parts: [text('Pay the bill')] },
      { id: idAt(1, 1), role: 'assistant', parts: [text('May I?'), { type: 'data-asks', data: ['ask_1'] }], metadata: { answered: idAt(1, 0) } },
      { id: idAt(2, 0), role: 'user', parts: [text('And the rest?')] },
      { id: idAt(2, 1), role: 'assistant', parts: [text('Same question'), { type: 'data-asks', data: ['ask_1'] }], metadata: { answered: idAt(2, 0) } },
      { id: idAt(2, 2), role: 'user', parts: [text('Hello?')] },
      { id: idAt(2, 3), role: 'assistant', parts: [], metadata: { answered: idAt(2, 2) } },
      { id: idAt(2, 4), role: 'user', parts: [text('Go')] },
      { id: idAt(2, 5), role: 'assistant', parts: [text('Half')], metadata: { answered: idAt(2, 4), stopped: true, stoppedBy: 'Maya' } },
      { id: idAt(2, 6), role: 'user', parts: [text('One more')], metadata: { followUp: true, read: false } },
      { id: idAt(2, 7), role: 'assistant', parts: [], metadata: { answered: idAt(2, 6), stopped: true, stoppedBy: 'Maya' } },
    ]
    const thread = {
      id: 'ops', agentId: 'ops', lead: 'ops', members: ['ops'], title: 'Ops', root: null, readOnly: false, archived: false, activeTurn: null, turns: [], ends: [],
      progress: null, source: 'app', createdAt: '2026-12-01T08:00:00Z', updatedAt: '2026-12-02T08:00:00Z', messages, tasks: [],
    }
    client.setQueryData(['asks', 'ops'], [])
    client.setQueryData(['threads', 'open'], [])
    client.setQueryData(['bots', 'all'], [bot])
    client.setQueryData(['thread', 'ops'], thread)
    const asks = { Cards: ({ ids }: { ids: string[] }) => `[${ids.join()}]`, Pending: () => null }
    const render = (): string => renderToStaticMarkup(react.createElement(QueryClientProvider, { client }, react.createElement(Chat, { bot, threadId: 'ops', asks })))
      .replace(/<[^>]+>/g, '|').replace(/\|+/g, '|')
    const words = render()
    assert.match(words, /\|Tuesday, Dec 1\|Pay the bill\|.*\|May I\?\|Reply\|Copy\|9:01 AM\|Wednesday, Dec 2\|And the rest\?\|.*\|Same question\|\[ask_1\]\|/)
    assert.equal(words.match(/\[ask_1\]/g)?.length, 1)
    assert.equal(words.match(/Dec 2/g)?.length, 1)
    assert.match(words, /\|Hello\?\|.*\|Didn’t finish\.\|Go\|/)
    assert.match(words, /\|Half\|Maya stopped this reply\.\|Reply\|Copy\|9:05 AM\|One more\|.*\|Not answered\|Retry\|/)
    assert.equal(words.match(/stopped this reply/g)?.length, 1)

    const { keepPicked } = await vite.ssrLoadModule('/src/lib/drafts.ts')
    const chips = [idAt(1, 1), 'gone'].map((id) => {
      keepPicked({ threadId: 'ops', picked: { kind: 'message', id, name: 'Ops', text: 'May I?' } })
      return render().includes('Replying to Ops')
    })
    assert.deepEqual(chips, [true, false])
  } finally {
    client.clear()
    await vite.close()
  }
})
