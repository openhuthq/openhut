import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { McpApps, McpRequest } from '@openhut/common/team/mcp.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { settings } from '../../../src/server/platform/settings.ts'
import { teamService } from '../../../src/server/team/team-service.ts'
import { accountOf } from '../../../src/server/team/identity.ts'
import { addPeople } from '../people.ts'
import { aiApp, api, cookieOf, serve } from './oauth-app.ts'

await migrate()
await addPeople([{ id: 'usr_mcpown', email: 'mcpown@example.com', role: 'owner' }, { id: 'usr_mcpmem', email: 'mcpmem@example.com', role: 'member' }])
const { app, origin } = await serve()
test.after(() => app.close())
await settings.setAddress(origin)
const address = `${origin}/mcp`
const signIn = async (id = 'usr_mcpown') => cookieOf({ origin, account: await accountOf(id) })
let cookie = await signIn()
const listed = (who = cookie) => api<McpApps>({ url: `${origin}/api/mcp-apps`, cookie: who })

test('an AI app signs in, gets only what was ticked, and shows up with its device', async () => {
  const claude = aiApp({ name: 'Claude Code (openhut)' })
  const page = await claude.ask({ address, cookie })
  assert.equal(page.pathname, '/allow-app')
  const asked = await api<McpRequest>({ url: `${origin}/api/mcp-requests?query=${encodeURIComponent(page.search.slice(1))}`, cookie })
  assert.deepEqual(asked, { object: 'mcp_request', name: 'Claude Code', host: null, scopes: ['read', 'deploy', 'chat', 'manage', 'apps', 'feedback', 'memory_read', 'memory_write', 'app_data'] })
  const { url } = await claude.answer({ page, cookie, scopes: ['chat'] })
  assert.equal(url!.origin, 'http://localhost:33418')
  await claude.finish({ address, url: url! })
  assert.deepEqual(await claude.tools(address), ['list_bots', 'read_bot', 'list_connections', 'list_apps', 'read_app', 'list_computers', 'start_thread', 'reply_thread', 'read_thread'])
  const { address: shown, data: [row] } = await listed()
  assert.equal(shown, address)
  assert.deepEqual({ name: row!.name, host: row!.host, device: row!.device, scopes: row!.scopes }, { name: 'Claude Code', host: null, device: 'Mac', scopes: ['read', 'chat'] })
  assert.ok(row!.lastUsedAt)
  assert.deepEqual((await listed(await signIn('usr_mcpmem'))).data, [], 'nobody else sees it')

  await api({ url: `${origin}/api/mcp-apps/${row!.id}`, cookie, method: 'PATCH', body: { scopes: ['manage', 'feedback'] } })
  const after = await claude.tools(address)
  assert.ok(after.includes('submit_feedback') && after.includes('create_bot') && !after.includes('start_thread'), 'a change counts at once')

  assert.equal((await listed()).feedback, true)
  const feedback = (feedback: boolean) => api({ url: `${origin}/api/mcp-apps`, cookie, method: 'PATCH', body: { feedback } })
  await feedback(false)
  assert.equal((await listed()).feedback, false)
  assert.equal((await listed(await signIn('usr_mcpmem'))).feedback, true)
  assert.deepEqual(await claude.tools(address), after.filter((tool) => tool !== 'submit_feedback'))
  await feedback(true)
  assert.deepEqual(await claude.tools(address), after)

  await db.deleteFrom('session').execute()
  claude.expire()
  assert.ok((await claude.tools(address)).includes('create_bot'), 'it refreshes on its own, also after the person signed out of the browser')
  cookie = await signIn()

  assert.equal((await fetch(`${origin}/api/mcp-apps/${row!.id}`, { method: 'DELETE', headers: { cookie: await signIn('usr_mcpmem') } })).status, 404)
  await api({ url: `${origin}/api/mcp-apps/${row!.id}`, cookie, method: 'DELETE' })
  assert.equal((await claude.ask({ address, cookie })).pathname, '/allow-app', 'a removed app has to ask again')
})

test('signed out, the same page opens first, and works once the person signs in', async () => {
  const claude = aiApp()
  const page = await claude.ask({ address })
  assert.equal(page.pathname, '/allow-app')
  assert.equal((await claude.answer({ page, cookie: '', scopes: ['read'] })).status, 401)
  const { url } = await claude.answer({ page, cookie, scopes: ['read'] })
  await claude.finish({ address, url: url! })
  assert.ok((await claude.tools(address)).includes('list_bots'))
})

test('Cancel goes back to the app with no access', async () => {
  const claude = aiApp()
  const before = (await listed()).data.length
  const { url } = await claude.answer({ page: await claude.ask({ address, cookie }), cookie, scopes: ['read'], accept: false })
  assert.equal(url!.searchParams.get('error'), 'access_denied')
  assert.equal((await listed()).data.length, before)
})

test('a changed request, or one for another address, is refused', async () => {
  const claude = aiApp()
  const page = await claude.ask({ address, cookie })
  const changed = new URL(page)
  changed.searchParams.set('redirect_uri', 'https://evil.example/callback')
  assert.equal((await claude.answer({ page: changed, cookie, scopes: ['read'] })).status, 409)
  const elsewhere = new URL(page)
  elsewhere.searchParams.set('resource', 'https://other.example/mcp')
  assert.equal((await claude.answer({ page: elsewhere, cookie, scopes: ['read'] })).status, 409)
  const away = await fetch(`${origin}/api/auth/allow-app?resource=${encodeURIComponent('https://evil.example/mcp')}`, { redirect: 'manual' })
  assert.equal(away.status, 400)
})

test('a website app shows its address, not the device', async () => {
  const web = aiApp({ name: 'Claude', redirect: 'https://claude.ai/api/mcp/auth_callback' })
  const page = await web.ask({ address, cookie })
  const { url } = await web.answer({ page, cookie, scopes: ['read'] })
  assert.equal(url!.host, 'claude.ai')
  const row = (await listed()).data.find((each) => each.name === 'Claude')!
  assert.deepEqual([row.host, row.device], ['claude.ai', null])
})

test('a new password, or leaving the team, ends every app’s access', async () => {
  const claude = aiApp()
  const allow = async () => {
    const who = await signIn('usr_mcpmem')
    const { url } = await claude.answer({ page: await claude.ask({ address, cookie: who }), cookie: who, scopes: ['read'] })
    await claude.finish({ address, url: url! })
    assert.ok((await claude.tools(address)).length)
  }
  await allow()
  await teamService.deletePerson({ actor: { id: 'usr_mcpown', email: 'mcpown@example.com', role: 'owner' }, id: 'usr_mcpmem' })
  await assert.rejects(claude.tools(address))
  await db.updateTable('member').set({ removed_at: null }).where('id', '=', 'usr_mcpmem').execute()
  await assert.rejects(claude.tools(address))
  await teamService.resetOwner({ password: 'a brand new password' })
  assert.deepEqual((await listed(await signIn())).data, [])
})
