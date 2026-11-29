import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { discordProfile } from '../../../../src/server/integrations/discord/profile.ts'
import { db, migrate } from '../../../../src/server/platform/db.ts'
import { keyOf } from '../../../../src/server/platform/records.ts'
import { seal } from '../../../../src/server/platform/secrets.ts'
import { HOME } from '../../../../src/server/team/home.ts'

const TOKEN = 'fake-profile-token'
const AGENT = 'ag_prfsync1'
const PNG = Buffer.from('a face').toString('base64')

await migrate()
await db.insertInto('person').values({ id: 'usr_prfownr', email: 'profile@example.com', role: 'owner', removed_at: null }).execute()
await db.insertInto('agent').values({ id: AGENT, name: 'Ramadan (CI)', owner_id: 'usr_prfownr', instructions: '#', model: 'sonnet', net: 52, channel_key: seal('k'.repeat(48)), wanted: 'running' }).execute()
await db.insertInto('channel').values({ id: 'ch_prfsync1', agent_id: AGENT, kind: 'discord', status: 'connected', account: '@ci-bot-7', owner_address: '', open: false, allowed: '1', secrets: seal(JSON.stringify({ botToken: TOKEN })) }).execute()
await db.insertInto('github_face').values({ agent_id: AGENT, sha256: 'face-1', png: PNG, url: null }).execute()

type Answer = { status: number; body: unknown }
function fakeDiscord(t: TestContext, { username = 'ci-bot-7', description = '', rename = { status: 200, body: {} }, nick = { status: 200, body: {} } }: { username?: string; rename?: Answer; nick?: Answer; description?: string } = {}) {
  const calls: { method: string; path: string; body: Record<string, unknown> }[] = []
  let current = username
  t.mock.method(globalThis, 'fetch', async (url: string | URL, init?: RequestInit) => {
    const path = new URL(String(url)).pathname.replace('/api/v10', '')
    const method = init?.method ?? 'GET'
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {}
    calls.push({ method, path, body })
    if (method === 'GET' && path === '/users/@me') return Response.json({ id: '1', username: current })
    if (method === 'GET' && path === '/applications/@me') return Response.json({ id: '1', description })
    if (method === 'PATCH' && path === '/applications/@me') return Response.json({ id: '1', description: body.description })
    if (method === 'GET' && path === '/users/@me/guilds') return Response.json([{ id: '10', name: 'Craft' }])
    if (method === 'PATCH' && path === '/users/@me' && 'username' in body) {
      if (rename.status === 200) current = String(body.username)
      return Response.json(rename.body, { status: rename.status })
    }
    if (method === 'PATCH' && path === '/users/@me') return Response.json({ id: '1' })
    if (method === 'PATCH' && path === '/guilds/10/members/@me') return Response.json(nick.body, { status: nick.status })
    return Response.json({ message: 'Not found' }, { status: 404 })
  })
  return calls
}
const patches = (calls: ReturnType<typeof fakeDiscord>) => calls.filter((each) => each.method === 'PATCH').map(({ path, body }) => ({ path, body }))

test('a renamed bot with a new face gets the agent\'s exact name and picture', async (t) => {
  const calls = fakeDiscord(t)
  await discordProfile.sync(AGENT)
  assert.deepEqual(patches(calls), [
    { path: '/users/@me', body: { avatar: `data:image/png;base64,${PNG}` } },
    { path: '/users/@me', body: { username: 'Ramadan (CI)' } },
  ])
  assert.equal(discordProfile.problem(AGENT), undefined)
})

test('a bot that already matches is left alone', async (t) => {
  const calls = fakeDiscord(t, { username: 'Ramadan (CI)' })
  await discordProfile.sync(AGENT)
  assert.deepEqual(patches(calls), [])
})

test('when Discord limits name changes, servers get the name as a nickname at once and the username is tried again later', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  await db.updateTable('agent').set({ name: 'Feras (DB)' }).where('id', '=', AGENT).execute()
  const limited = { status: 400, body: { code: 50035, message: 'Invalid Form Body', errors: { username: { _errors: [{ code: 'USERNAME_RATE_LIMIT', message: 'You are changing your username too fast.' }] } } } }
  const calls = fakeDiscord(t, { username: 'Ramadan (CI)', rename: limited })
  await discordProfile.sync(AGENT)
  assert.deepEqual(patches(calls).slice(1), [{ path: '/guilds/10/members/@me', body: { nick: 'Feras (DB)' } }])
  assert.equal(discordProfile.problem(AGENT), undefined)
  const later = fakeDiscord(t, { username: 'Ramadan (CI)' })
  t.mock.timers.tick(30 * 60_000)
  await discordProfile.sync(AGENT)
  assert.deepEqual(patches(later).map(({ body }) => body), [{ username: 'Feras (DB)' }, { nick: null }])
})

test('a name Discord refuses falls back to a nickname and shows why, with what to do when the nickname fails too', async (t) => {
  await db.updateTable('agent').set({ name: 'Discord Helper' }).where('id', '=', AGENT).execute()
  const refused = { status: 400, body: { code: 50035, message: 'Invalid Form Body', errors: { username: { _errors: [{ code: 'USERNAME_INVALID_CONTAINS', message: 'Username cannot contain "discord"' }] } } } }
  fakeDiscord(t, { username: 'Feras (DB)', rename: refused, nick: { status: 403, body: { message: 'Missing Permissions' } } })
  await discordProfile.sync(AGENT)
  assert.equal(discordProfile.problem(AGENT), 'Its nickname in Craft didn\'t change (Missing Permissions). In that server, let it change its nickname. Discord doesn\'t allow "Discord Helper" as a bot\'s name (Username cannot contain "discord"), so its servers show it as a nickname.')
})

test('a Discord that can\'t be reached shows on the channel, and a retry clears it', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error(`connect ECONNREFUSED with ${TOKEN}`) })
  await discordProfile.sync(AGENT)
  assert.equal(discordProfile.problem(AGENT), 'Can\'t reach Discord (connect ECONNREFUSED with …). Try again.')
  t.mock.restoreAll()
  await db.updateTable('agent').set({ name: 'Ramadan (CI)' }).where('id', '=', AGENT).execute()
  fakeDiscord(t, { username: 'Ramadan (CI)' })
  await discordProfile.sync(AGENT)
  assert.equal(discordProfile.problem(AGENT), undefined)
})

test('a new job becomes the bot\'s About Me, and an unchanged one is left alone', async (t) => {
  const value = JSON.stringify({ name: 'Ramadan (CI)', bio: 'Watches logs for alerts', instructions: '#', wanted: 'running', createdAt: '2026-11-29' })
  await db.insertInto('record').values({ key: keyOf({ collection: 'agent', id: AGENT }), collection: 'agent', id: AGENT, workspace: HOME, parent: null, ver: 1, value, secret: null, personal: false, deleted: false }).execute()
  const calls = fakeDiscord(t, { username: 'Ramadan (CI)', description: 'Old job' })
  await discordProfile.sync(AGENT)
  assert.deepEqual(patches(calls), [{ path: '/applications/@me', body: { description: 'Watches logs for alerts' } }])
  const again = fakeDiscord(t, { username: 'Ramadan (CI)', description: 'Watches logs for alerts' })
  await discordProfile.sync(AGENT)
  assert.deepEqual(patches(again), [])
})
