import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MutationObserver, QueryClient, QueryObserver } from '@tanstack/react-query'
import { createServer } from 'vite'

test('publishing again after a failure follows its progress only once the server has taken it', async (t) => {
  const root = new URL('../../../', import.meta.url).pathname
  const vite = await createServer({ root, configFile: false, resolve: { alias: { '@': `${root}src` } }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'silent' })
  const client = new QueryClient()
  try {
    const { publishing } = await vite.ssrLoadModule('/src/app/layout/team-apps.tsx')
    const app = { id: 'app_1', release: 'rev_1', title: 'Refund desk', host: 'refund-desk.internal.example.test' }
    const seen: string[] = []
    const server = { publishing: false }
    t.mock.method(globalThis, 'fetch', async () => {
      seen.push('publish')
      await new Promise((done) => setTimeout(done, 20))
      server.publishing = true
      seen.push('taken')
      return Response.json({ publishing: true })
    })
    const status = new QueryObserver(client, {
      queryKey: ['publish', app.id, app.release],
      queryFn: () => {
        seen.push('status')
        return { ...server }
      },
    })
    const stop = status.subscribe(() => {})
    await status.refetch()
    await new MutationObserver(client, publishing({ client, app })).mutate(['maya@example.test'])
    await new Promise((done) => setTimeout(done, 20))
    stop()
    assert.deepEqual(seen, ['status', 'publish', 'taken', 'status'])
    assert.deepEqual(status.getCurrentResult().data, { publishing: true })
  } finally {
    client.clear()
    await vite.close()
  }
})
