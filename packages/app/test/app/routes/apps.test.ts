import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClientProvider } from '@tanstack/react-query'
import { createServer } from 'vite'
import { BOTS_KEY, ME_KEY } from '../../../src/lib/query-keys.ts'

test('a live app opens at its own address in a new tab, a draft opens inside, and only admins get the menu', async () => {
  const root = new URL('../../../', import.meta.url).pathname
  const vite = await createServer({ root, configFile: false, resolve: { alias: { '@': `${root}src` } }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'silent' })
  try {
    const { AppsPage } = await vite.ssrLoadModule('/src/app/routes/apps.tsx')
    const { client } = await vite.ssrLoadModule('/src/db/client.ts')
    const app = { bot: 'ag_gone', version: 2, icon: null }
    client.setQueryData(['team-apps'], { base: 'internal.example.test', apps: [
      { ...app, id: 'app_live', title: 'Refund desk', bot: 'ag_growth', live: 1, slug: 'refund-desk' },
      { ...app, id: 'app_draft', title: 'post planner', live: null, slug: 'post-planner' },
    ] })
    client.setQueryData([...BOTS_KEY, 'all'], [{ id: 'ag_growth', name: 'Growth' }])
    const render = (role: string) => {
      client.setQueryData(ME_KEY, { user: { role } })
      return renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(AppsPage)))
    }
    const admin = render('admin')
    assert.match(admin, /<a id="app_live"[^>]*href="https:\/\/refund-desk\.internal\.example\.test" target="_blank" rel="noopener noreferrer"/)
    assert.match(admin, /<a id="app_draft"[^>]*href="\/apps\/app_draft"/)
    assert.equal(admin.match(/Opens in a new tab/g)?.length, 1)
    assert.ok(admin.includes('aria-label="More for Refund desk"'))
    assert.ok(!admin.includes('More for post planner'))
    assert.ok(admin.includes('>Update · Growth<') && admin.includes('>Draft<'))
    assert.ok(admin.includes('>P</span>'), 'an app without an icon shows a capital letter')
    const member = render('member')
    assert.ok(member.includes('>Growth<') && !member.includes('More for post planner') && !member.includes('Update'))
    client.clear()
  } finally {
    await vite.close()
  }
})
