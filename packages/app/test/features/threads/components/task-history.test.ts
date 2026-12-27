import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createServer } from 'vite'

test('task activity renders before any visible chat rows and keeps the plan when Main answers', async () => {
  const root = new URL('../../../../', import.meta.url).pathname
  const vite = await createServer({
    root, configFile: false, resolve: { alias: { '@': root + 'src' } },
    server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'silent',
  })
  const client = new QueryClient()
  try {
    const { TaskHistory } = await vite.ssrLoadModule('/src/features/threads/components/task-history.tsx')
    const bot = { id: 'ops', name: 'Ops' }
    const thread = {
      id: 'task', root: 'original', source: 'app', replies: 0, updatedAt: 'now',
      messages: [{ id: 'copy', role: 'user', parts: [{ type: 'text', text: 'Fix SEO' }] }],
      progress: { state: 'working', steps: [{ text: 'Check redirects', done: false }], links: [] },
    }
    const html = (doing?: string) => renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(TaskHistory, { bot, thread, doing })))
    const during = html('Inspecting the site')
    assert.match(during, /Fix SEO/)
    assert.match(during, /Check redirects/)
    assert.match(during, /Inspecting the site/)
    client.setQueryData(['history', thread.id, thread.updatedAt, 'summary'], { answer: 'Redirects fixed' })
    const after = html()
    assert.match(after, /Redirects fixed/)
    assert.match(after, /Check redirects/)
    assert.doesNotMatch(after, /Inspecting the site/)
  } finally {
    client.clear()
    await vite.close()
  }
})
