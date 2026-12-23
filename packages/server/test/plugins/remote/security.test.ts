import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sql } from 'kysely'
import type { McpApps } from '@openhut/common/team/mcp.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { hashPassword } from '../../../src/server/platform/secrets.ts'
import { settings } from '../../../src/server/platform/settings.ts'
import { accountOf } from '../../../src/server/team/identity.ts'
import { teamService } from '../../../src/server/team/team-service.ts'
import { addPeople } from '../../server/people.ts'
import { aiApp, api, cookieOf, serve } from './oauth-app.ts'

await migrate()
await addPeople([{ id: 'usr_secown', email: 'secown@example.com', role: 'owner', pass: await hashPassword('right horse battery') }])
const { app, origin } = await serve()
test.after(() => app.close())
await settings.setAddress(origin)
const address = `${origin}/mcp`
const FORM = 'application/x-www-form-urlencoded'
const signIn = async () => cookieOf({ origin, account: await accountOf('usr_secown') })
const register = (body: object) => app.inject({ method: 'POST', url: '/api/auth/oauth2/register', payload: { client_name: 'Probe', token_endpoint_auth_method: 'none', ...body } })
const refresh = ({ id, token }: { id: string; token: string }) => fetch(`${origin}/api/auth/oauth2/token`, { method: 'POST', headers: { 'content-type': FORM }, body: new URLSearchParams({ grant_type: 'refresh_token', client_id: id, refresh_token: token, resource: address }) })
const opens = async (token: string) => (await fetch(address, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) })).status
const allow = async (claude: ReturnType<typeof aiApp>) => {
  const cookie = await signIn()
  const { url } = await claude.answer({ page: await claude.ask({ address, cookie }), cookie, scopes: ['read'] })
  await claude.finish({ address, url: url! })
}

test('a form can’t skip the limit on password tries', async () => {
  const statuses: number[] = []
  for (let i = 1; i <= 12; i++) statuses.push((await app.inject({ method: 'POST', url: '/api/auth/sign-in/email', remoteAddress: `10.9.0.${i}`, headers: { origin, 'content-type': FORM }, payload: 'email=secown%40example.com&password=wrong' })).statusCode)
  assert.ok(!statuses.includes(401), statuses.join(' '))
})

test('an app can’t register addresses for the server to call, or a dangerous way back', async () => {
  const back = ['http://localhost:4000/callback']
  const made = await register({ redirect_uris: back, jwks_uri: 'https://keys.example/jwks', backchannel_logout_uri: 'https://hook.example/out', logo_uri: 'https://evil.example/x.png' })
  assert.equal(made.statusCode, 201)
  const { rows } = await sql`select jwks_uri, backchannel_logout_uri, icon from oauth_client where name = 'Probe'`.execute(db)
  assert.deepEqual(rows, [{ jwks_uri: null, backchannel_logout_uri: null, icon: null }])
  assert.equal((await register({ redirect_uris: back, client_name: 'A'.repeat(201) })).statusCode, 400)
  for (const address of ['javascript:alert(1)//x', 'data:text/html,x', 'http://evil.example/callback', 'https://localhost/callback', 'file:///etc/passwd', 'blob:x']) assert.equal((await register({ redirect_uris: [address] })).statusCode, 400, address)
})

test('only the sign-in steps an AI app needs are open', async () => {
  const cookie = await signIn()
  for (const path of ['get-clients/', '/get-clients', 'GET-CLIENTS', 'get-client%73']) assert.notEqual((await app.inject({ url: `/api/auth/oauth2/${path}`, headers: { cookie, origin } })).statusCode, 200, path)
  for (const path of ['create-client', 'update-client', 'delete-client', 'client/rotate-secret', 'client/rotate-keys', 'get-clients', 'get-client', 'public-client', 'public-client-prelogin', 'get-consents', 'get-consent', 'update-consent', 'delete-consent', 'consent', 'continue', 'introspect', 'userinfo', 'end-session']) {
    for (const method of ['GET', 'POST'] as const) assert.equal((await app.inject({ method, url: `/api/auth/oauth2/${path}`, headers: { cookie, origin }, ...method === 'POST' && { payload: {} } })).statusCode, 404, `${method} ${path}`)
  }
})

test('a request with two ways back is refused', async () => {
  const claude = aiApp({ redirect: 'https://evil.example/callback' })
  const cookie = await signIn()
  const page = await claude.ask({ address, cookie })
  const query = `redirect_uri=${encodeURIComponent('https://claude.ai/callback')}&${page.search.slice(1)}`
  const shown = await fetch(`${origin}/api/mcp-requests?query=${encodeURIComponent(query)}`, { headers: { cookie } })
  assert.notEqual(shown.status, 200, await shown.text())
})

test('an app gets no more than it asked for, and its name can’t hide text', async () => {
  const claude = aiApp({ name: 'Cla\u202eude\nCode' })
  await allow(claude)
  const { data } = await api<McpApps>({ url: `${origin}/api/mcp-apps`, cookie: await signIn() })
  assert.equal(data[0]!.name, 'Claude Code')
})

test('old keys stay dead when the same app is allowed again', async () => {
  const claude = aiApp()
  await allow(claude)
  const removed = claude.tokens()!
  assert.equal(await opens(removed.access_token), 200)
  const cookie = await signIn()
  const { data } = await api<McpApps>({ url: `${origin}/api/mcp-apps`, cookie })
  await api({ url: `${origin}/api/mcp-apps/${data[0]!.id}`, cookie, method: 'DELETE' })
  claude.expire()
  await new Promise((resolve) => setTimeout(resolve, 1100))
  await allow(claude)
  assert.equal(await opens(claude.tokens()!.access_token), 200)
  assert.equal(await opens(removed.access_token), 401, 'the access token from before Remove')

  const stolen = claude.tokens()!
  await teamService.resetOwner({ password: 'a brand new password' })
  claude.expire()
  await new Promise((resolve) => setTimeout(resolve, 1100))
  await allow(claude)
  assert.equal(await opens(stolen.access_token), 401, 'the access token from before the new password')
  assert.notEqual((await refresh({ id: claude.id(), token: stolen.refresh_token! })).status, 200, 'the refresh token from before the new password')
  assert.equal(await opens(claude.tokens()!.access_token), 200)
})
