import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MutationObserver, QueryClient, QueryObserver } from '@tanstack/react-query'
import { toast } from 'sonner'
import { createServer } from 'vite'

test('publishing again after a failure follows its progress only once the server has taken it', async (t) => {
  const root = new URL('../../../', import.meta.url).pathname
  const vite = await createServer({ root, configFile: false, resolve: { alias: { '@': `${root}src` } }, server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', logLevel: 'silent' })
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

test('a picked bot shows at once, and goes back with the server’s reason when it says no', async (t) => {
  const root = new URL('../../../', import.meta.url).pathname
  const vite = await createServer({ root, configFile: false, resolve: { alias: { '@': `${root}src` } }, server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', logLevel: 'silent' })
  try {
    const { assigning } = await vite.ssrLoadModule('/src/db/team-apps.ts')
    const { client } = await vite.ssrLoadModule('/src/db/client.ts')
    const said = t.mock.method(toast, 'error', () => 0)
    const app = { id: 'app_1', title: 'Refund desk', bot: '' }
    client.setQueryData(['team-apps'], { base: null, apps: [app, { ...app, id: 'app_2' }] })
    const bots = () => client.getQueryData(['team-apps']).apps.map((each: { bot: string }) => each.bot)
    const seen: unknown[] = []
    const answers = [Response.json({ id: app.id, bot: 'ag_nora' }), Response.json({ error: { type: 'invalid_request_error', message: 'You can’t use that bot.' } }, { status: 403 })]
    t.mock.method(globalThis, 'fetch', async (path: string, init: RequestInit) => {
      seen.push([init.method, path, init.body, bots()])
      return answers.shift()
    })
    await new MutationObserver(client, assigning(app)).mutate('ag_nora')
    assert.deepEqual(bots(), ['ag_nora', ''])
    await assert.rejects(new MutationObserver(client, assigning(app)).mutate('ag_milo'))
    assert.deepEqual(bots(), ['ag_nora', ''])
    assert.deepEqual(seen, [
      ['PATCH', '/api/team-apps/app_1', '{"bot":"ag_nora"}', ['ag_nora', '']],
      ['PATCH', '/api/team-apps/app_1', '{"bot":"ag_milo"}', ['ag_milo', '']],
    ])
    assert.deepEqual(said.mock.calls.map(({ arguments: [title, options] }) => [title, options.description]), [['Refund desk', 'You can’t use that bot.']])
    client.clear()
  } finally {
    await vite.close()
  }
})

test('deleting uses the confirmed revision and only removes the app after success', async (t) => {
  const root = new URL('../../../', import.meta.url).pathname
  const vite = await createServer({ root, configFile: false, resolve: { alias: { '@': `${root}src` } }, server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', logLevel: 'silent' })
  try {
    const { deletingApp } = await vite.ssrLoadModule('/src/db/team-apps.ts')
    const { client } = await vite.ssrLoadModule('/src/db/client.ts')
    const app = { id: 'app_1', artifact: 'art_1', release: 'rev_1' }
    const other = { id: 'app_2' }
    const list = ['team-apps']
    client.setQueryData(list, { base: null, apps: [app, other] })
    client.setQueryData(['artifacts', app.artifact], { id: app.artifact })
    const answers = [
      Response.json({ error: { type: 'invalid_request_error', message: 'Try again.' } }, { status: 424 }),
      Response.json({ id: app.id, object: 'team_app', deleted: true }),
    ]
    t.mock.method(globalThis, 'fetch', async (path: string, init: RequestInit) => {
      assert.deepEqual([init.method, path, init.body], ['DELETE', '/api/team-apps/app_1', '{"release":"rev_1"}'])
      return answers.shift()
    })
    const remove = new MutationObserver(client, deletingApp)
    await assert.rejects(remove.mutate(app), /Try again/)
    assert.deepEqual(client.getQueryData(list).apps, [app, other])
    await remove.mutate(app)
    assert.deepEqual(client.getQueryData(list).apps, [other])
    assert.equal(client.getQueryData(['artifacts', app.artifact]), undefined)
    client.clear()
  } finally {
    await vite.close()
  }
})

test('code a person pushed says how many files and who pushed them', async () => {
  const root = new URL('../../../', import.meta.url).pathname
  const vite = await createServer({ root, configFile: false, resolve: { alias: { '@': `${root}src` } }, server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', logLevel: 'silent' })
  try {
    const { Code } = await vite.ssrLoadModule('/src/app/layout/team-apps.tsx')
    const code = { remote: null, note: null, files: 12, pushed: null }
    assert.match(renderToStaticMarkup(createElement(Code, { ...code, pushed: 'Omar pushed them with Claude Code.' })), />12 files\. Omar pushed them with Claude Code\.<\/p><\/div>$/)
    assert.equal(renderToStaticMarkup(createElement(Code, code)), '')
  } finally {
    await vite.close()
  }
})

test('changing the address keeps the reviewed host and viewers, and unpublishing ignores the edit', async (t) => {
  const root = new URL('../../../', import.meta.url).pathname
  const vite = await createServer({ root, configFile: false, resolve: { alias: { '@': `${root}src` } }, server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', logLevel: 'silent' })
  const client = new QueryClient()
  try {
    const { publishing } = await vite.ssrLoadModule('/src/app/layout/team-apps.tsx')
    const reviewed = { release: 'rev_1', host: 'ops-12345678.internal.example.test' }
    const app = { ...reviewed, id: 'app_1', title: 'Ops' }
    const viewers = ['maya@example.test']
    const requests: unknown[] = []
    t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
      requests.push([url, JSON.parse(String(init.body))])
      return Response.json({ url: null })
    })
    const change = new MutationObserver(client, publishing({ client, app, address: 'ops' }))
    await change.mutate(viewers)
    await change.mutate(null)
    assert.deepEqual(requests, [
      ['/api/team-apps/app_1/publish', { ...reviewed, viewers, address: 'ops' }],
      ['/api/team-apps/app_1/unpublish', reviewed],
    ])
  } finally {
    client.clear()
    await vite.close()
  }
})
