import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

test('the main chat counts its open tasks and stays quiet for its own reply', async () => {
  const root = new URL('../../../../', import.meta.url).pathname
  const vite = await createServer({
    root, configFile: false, resolve: { alias: { '@': root + 'src' } },
    server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'silent',
  })
  try {
    const { OpenTasks } = await vite.ssrLoadModule('/src/features/threads/components/open-tasks.tsx')
    const bot = { id: 'ops', name: 'Ops' }
    const item = (id: string) => ({ id, title: id, detail: 'Working' })
    const html = (...ids: string[]) => renderToStaticMarkup(createElement(OpenTasks, { bot, items: ids.map(item) }))
    assert.equal(html(), '')
    assert.equal(html('ops'), '')
    assert.match(html('ops', 'th_a'), /data-slot="creature"[^>]*aria-label="Ops"/)
    assert.match(html('ops', 'th_a'), /Waiting for 1 task to finish</)
    assert.match(html('th_a', 'th_b'), /aria-expanded="false".*Waiting for 2 tasks to finish</)
  } finally {
    await vite.close()
  }
})
