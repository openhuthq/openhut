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
    server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', logLevel: 'silent',
  })
  const client = new QueryClient()
  try {
    const { TaskHistory } = await vite.ssrLoadModule('/src/features/threads/components/task-history.tsx')
    const bot = { id: 'ops', name: 'Ops' }
    const thread = {
      id: 'task', title: 'Search ranking', root: 'original', source: 'app', replies: 0, updatedAt: 'now',
      messages: [{ id: 'copy', role: 'user', parts: [{ type: 'text', text: 'Fix SEO' }] }],
      progress: { state: 'working', steps: [{ text: 'Check redirects', done: false }], links: [] },
    }
    const html = (doing?: string) => renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(TaskHistory, { bot, thread, doing })))
    const during = html('Inspecting the site')
    assert.match(during, /Fix SEO/)
    const named = renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(TaskHistory, { bot, thread: { ...thread, title: 'Fix SEO' } })))
    assert.doesNotMatch(named, /Fix SEO/, 'the title above already says it')
    assert.match(during, /Check redirects/)
    assert.match(during, /Inspecting the site/)
    assert.deepEqual(['Inspecting the site', 'Working', 'Check redirects'].map((doing) => html(doing).includes('shimmer')), [true, false, false])
    client.setQueryData(['history', thread.id, thread.updatedAt, 'summary'], { answer: 'Redirects fixed' })
    const after = html()
    assert.match(after, /Redirects fixed/)
    assert.match(after, /Check redirects/)
    assert.doesNotMatch(after, /Inspecting the site/)

    client.setQueryData(['history', thread.id, thread.updatedAt, 'summary'], { runs: [{ id: 'run', coder: 'codex', title: 'Fix SEO' }] })
    client.setQueryData(['thread', 'run'], { id: 'run', title: 'Fix SEO', messages: [], progress: { ...thread.progress, steps: [...thread.progress.steps, { text: 'Run the tests', done: false }] } })
    const steps = html()
    assert.equal(steps.match(/Check redirects/g)?.length, 1)
    assert.equal(steps.match(/Run the tests/g)?.length, 1)

    const ended = { ...thread, id: 'ended', status: 'stopped', progress: null }
    const stopped = renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(TaskHistory, { bot, thread: ended, children: 'Stopped.' })))
    assert.equal(stopped.match(/Stopped/g)?.length, 1)
  } finally {
    client.clear()
    await vite.close()
  }
})
