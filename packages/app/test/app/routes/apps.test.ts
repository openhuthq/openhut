import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClientProvider } from '@tanstack/react-query'
import { createServer } from 'vite'
import { BOTS_KEY, ME_KEY } from '../../../src/lib/query-keys.ts'

test('apps open at their live or draft address and offer only the actions each person can use', async () => {
  const root = new URL('../../../', import.meta.url).pathname
  const vite = await createServer({ root, configFile: false, resolve: { alias: { '@': `${root}src` } }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'silent' })
  try {
    const { AppsPage } = await vite.ssrLoadModule('/src/app/routes/apps.tsx')
    const { AppsEmpty } = await vite.ssrLoadModule('/src/app/routes/apps-empty.tsx')
    const { client } = await vite.ssrLoadModule('/src/db/client.ts')
    const omar = { name: 'Omar', email: 'omar@example.test' }
    const app = { release: 'rev_1', bot: '', owner: omar, version: 2, icon: null }
    const longName = 'Customer onboarding checklist for the European support team'
    client.setQueryData(['team-apps'], { base: 'internal.example.test', apps: [
      { ...app, id: 'app_live', title: 'Refund desk', bot: 'ag_growth', live: 1, slug: 'refund-desk', icon: 'data:image/svg+xml,%3Csvg/%3E' },
      { ...app, id: 'app_draft', title: 'post planner', live: null, slug: 'post-planner' },
      { ...app, id: 'app_empty', title: 'Vacation planner', live: null, slug: 'vacation-planner', version: 0 },
      { ...app, id: 'app_current', title: longName, live: 2, slug: 'onboarding' },
    ] })
    client.setQueryData([...BOTS_KEY, 'all'], [{ id: 'ag_growth', name: 'Growth' }])
    const render = (role: string, email = 'sara@example.test') => {
      client.setQueryData(ME_KEY, { user: { role, email } })
      return renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(AppsPage)))
    }
    const admin = render('admin')
    assert.match(admin, /<a id="app_live"[^>]*href="https:\/\/refund-desk\.internal\.example\.test" target="_blank" rel="noopener noreferrer"/)
    assert.match(admin, /<a id="app_draft"[^>]*href="\/apps\/app_draft"/)
    assert.equal(admin.match(/opens in a new tab/g)?.length, 2)
    assert.match(admin, /<img src="data:image\/svg\+xml,%3Csvg\/%3E" alt=""/)
    assert.ok(admin.includes(`title="${longName}"`))
    assert.doesNotMatch(admin, /Put your apps live/)
    assert.equal(admin.match(/>Live</g)?.length, 1)
    assert.match(admin, /, Growth looks after this app/)
    assert.match(admin, /, Omar owns this app/)
    assert.doesNotMatch(admin, /aria-label="[^"]*(?:Change bot|Assign a bot)/, 'the avatar only identifies the bot or owner')
    assert.equal(admin.match(/Update ready for/g)?.length, 1)
    assert.match(admin, /aria-label="Update ready for Refund desk\. Review it"/)
    assert.match(admin, />Draft<.*>Not deployed</)
    assert.match(admin, /<a id="app_empty"(?![^>]*href)[^>]*>/)
    assert.equal(admin.match(/More options for/g)?.length, 4, 'admins can delete live, draft and undeployed apps')
    assert.doesNotMatch(admin, /group-hover\/tile|opacity-0/)
    const member = render('member')
    assert.equal(member.match(/>Live</g)?.length, 2)
    assert.equal(member.match(/More options for/g)?.length, 1, 'members can edit through the assigned bot')
    assert.match(member, /aria-label="More options for Refund desk"/)
    assert.match(member, /<span class="sr-only">, Growth looks after this app<\/span>/)
    assert.doesNotMatch(member, /Update ready|Assign a bot|Change bot|Cloudflare/)
    const owner = render('member', omar.email)
    assert.doesNotMatch(owner, /aria-label="[^"]*Assign a bot/)
    assert.equal(owner.match(/More options for/g)?.length, 4, 'owners can assign a bot from the menu')
    assert.doesNotMatch(owner, /Update ready/)
    client.setQueryData([...BOTS_KEY, 'all'], [])
    assert.doesNotMatch(render('member', omar.email), /More options for post planner|post planner\. /, 'a team without bots has none to assign')
    client.setQueryData([...BOTS_KEY, 'all'], [{ id: 'ag_growth', name: 'Growth' }])
    client.setQueryData(['team-apps'], { base: null, apps: [{ ...app, id: 'app_launch', title: 'Launch check', slug: 'launch', bot: 'ag_growth', version: 0, live: null }] })
    const waiting = render('admin')
    assert.match(waiting, /Put your apps live.*Connect Cloudflare<\/button>.*Not deployed/, 'an admin is asked to connect until Cloudflare is')
    assert.doesNotMatch(waiting, /<a id="app_launch"[^>]*href=/)
    assert.match(waiting, /More options for Launch check/)
    assert.doesNotMatch(render('member'), /Connect Cloudflare/)
    client.setQueryData(['team-apps'], { base: 'internal.example.test', apps: [
      { ...app, id: 'app_wait', title: 'Tracker', slug: 'tracker', live: null, deployment: 'domain' },
      { ...app, id: 'app_failed', title: 'Report', slug: 'report', live: 1, deployment: 'failed' },
    ] })
    const progress = render('admin')
    assert.match(progress, /Publishing · Checking link/)
    assert.match(progress, /Waiting for the domain and sign-in/)
    assert.doesNotMatch(progress, />Draft<|Update ready/)
    assert.match(progress, /Publish failed for Report. Review and retry/)
    assert.match(progress, /https:\/\/report.internal.example.test/)
    assert.doesNotMatch(render('member', omar.email), /Review and retry/)
    const empty = (connected: boolean) => renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(AppsEmpty, { bots: [], admin: false, connected })))
    assert.match(empty(true), /href="\/settings\/mcp"[^>]*>Connect a coding app</)
    assert.ok(!empty(false).includes('Connect a coding app'))
    client.clear()
  } finally {
    await vite.close()
  }
})
