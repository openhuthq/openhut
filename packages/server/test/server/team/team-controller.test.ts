import { test } from 'node:test'
import assert from 'node:assert/strict'
import Fastify from 'fastify'
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { config } from '../../../src/server/platform/config.ts'
import { track } from '../../../src/server/platform/track.ts'
import { settings } from '../../../src/server/platform/settings.ts'
import { clearLimits } from '../../../src/server/platform/rate-limit.ts'
import { answerErrors } from '../../../src/server/platform/http-error.ts'
import { authController } from '../../../src/server/team/auth-controller.ts'
import { inviteController, meController, peopleController, installSettingsController, sessionController } from '../../../src/server/team/team-controller.ts'

await migrate()
const app = Fastify()
answerErrors(app)
app.setValidatorCompiler(validatorCompiler)
app.setSerializerCompiler(serializerCompiler)
await app.register(meController, { prefix: '/api/me' })
await app.register(peopleController, { prefix: '/api/members' })
await app.register(sessionController, { prefix: '/api/sessions' })
await app.register(authController)
await app.register(inviteController, { prefix: '/api/invites' })
await app.register(installSettingsController, { prefix: '/api/settings' })
await app.ready()
test.after(() => app.close())

const PASSWORD = 'correct horse battery'
let ip = 0
const call = async ({ method = 'GET', url, body, cookie, from = `10.0.0.${++ip}` }: { method?: string; url: string; body?: object; cookie?: string; from?: string }) => {
  const res = await app.inject({ method: method as 'GET', url, payload: body, headers: cookie ? { cookie } : {}, remoteAddress: from })
  return { status: res.statusCode, body: res.json(), cookie: String(res.headers['set-cookie'] ?? '').split(';')[0] }
}
let owner = ''

test('while there is no owner, the first visitor becomes it; two racing visitors make one owner, and owner sign-up then closes', async () => {
  const body = (email: string) => ({ email, password: PASSWORD, teamName: 'Acme Labs' })
  const race = await Promise.all(['a@example.com', 'b@example.com'].map((email) => call({ method: 'POST', url: '/api/members', body: body(email) })))
  assert.deepEqual(race.map((each) => each.status).sort(), [200, 409])
  const winner = race.find((each) => each.status === 200)
  assert.equal(winner?.body.role, 'owner')
  assert.match(winner?.cookie ?? '', /^openhut\.session_token=/)
  owner = winner?.cookie ?? ''
  assert.equal((await db.selectFrom('member').select('id').where('role', '=', 'owner').execute()).length, 1)
  assert.equal((await call({ method: 'POST', url: '/api/members', body: body('c@example.com') })).status, 409)
  assert.equal((await call({ url: '/api/me', cookie: owner })).status, 200)
  assert.equal((await call({ url: '/api/me' })).status, 401)
})

test('a new server shares usage data, without its hostname, until an admin turns it off; one with no saved choice doesn\'t', async () => {
  const { body } = await call({ url: '/api/settings', cookie: owner })
  assert.deepEqual([body.name, body.usageData, body.shareHostname], ['Acme Labs', true, false])
  assert.equal((await db.selectFrom('event').select('id').where('name', '=', 'server_identified').execute()).length, 1)
  assert.equal((await call({ method: 'PATCH', url: '/api/settings', body: { usageData: false }, cookie: owner })).body.usageData, false)
  await db.deleteFrom('setting').where('name', '=', 'share_events').execute()
  await settings.reload()
  assert.equal(settings.sharing(), false)
})

test('sign-in is rate limited per address and per email, until an owner reset clears it', async () => {
  const email = (await call({ url: '/api/me', cookie: owner })).body.user.email
  const tries = []
  for (let i = 0; i < 11; i++) tries.push((await call({ method: 'POST', url: '/api/auth/sign-in/email', body: { email, password: 'wrong password!' }, from: '10.9.9.9' })).status)
  assert.deepEqual([tries[0], tries[10]], [401, 429])
  assert.equal((await call({ method: 'POST', url: '/api/auth/sign-in/email', body: { email, password: PASSWORD } })).status, 429)
  assert.equal((await call({ method: 'POST', url: '/api/auth/sign-in/email', body: { email: 'nobody@example.com', password: PASSWORD }, from: '10.9.9.9' })).status, 429)
  clearLimits('login:')
  assert.equal((await call({ method: 'POST', url: '/api/auth/sign-in/email', body: { email, password: PASSWORD }, from: '10.9.9.9' })).status, 200)
})

test('an invite link works once, and not after it expires', async () => {
  const { body: invite } = await call({ method: 'POST', url: '/api/invites', body: { role: 'member' }, cookie: owner })
  const token = invite.link.split('/invite/')[1]
  await settings.setTeamName('Northwind')
  const shown = (await call({ url: `/api/invites/${token}` })).body
  await settings.setTeamName('')
  assert.deepEqual([shown.role, shown.team, shown.invitedBy], ['member', 'Northwind', (await call({ url: '/api/me', cookie: owner })).body.user.email])
  const joined = await call({ method: 'POST', url: '/api/members', body: { inviteToken: token, name: 'Mia', email: 'mia@example.com', password: PASSWORD } })
  assert.deepEqual([joined.status, joined.body.role, joined.body.name], [200, 'member', 'Mia'])
  assert.equal((await call({ method: 'POST', url: '/api/members', body: { inviteToken: token, name: 'Eve', email: 'eve@example.com', password: PASSWORD } })).status, 410)
  const { body: late } = await call({ method: 'POST', url: '/api/invites', body: { role: 'admin' }, cookie: owner })
  await db.updateTable('code').set({ expires_at: new Date(Date.now() - 1000) }).where('kind', '=', 'invite').execute()
  const lateToken = late.link.split('/invite/')[1]
  assert.equal((await call({ url: `/api/invites/${lateToken}` })).status, 410)
  assert.equal((await call({ method: 'POST', url: '/api/members', body: { inviteToken: lateToken, name: 'Eve', email: 'eve@example.com', password: PASSWORD } })).status, 410)
})

test('roles are enforced on the server: a member can\'t invite, change roles or see security; an admin can', async () => {
  const member = (await call({ method: 'POST', url: '/api/auth/sign-in/email', body: { email: 'mia@example.com', password: PASSWORD } })).cookie
  const mia = (await call({ url: '/api/me', cookie: member })).body.user.id
  assert.equal((await call({ method: 'POST', url: '/api/invites', body: { role: 'admin' }, cookie: member })).status, 403)
  assert.equal((await call({ method: 'PATCH', url: `/api/members/${mia}`, body: { role: 'admin' }, cookie: member })).status, 403)
  assert.equal((await call({ method: 'PATCH', url: '/api/settings', body: { usageData: true }, cookie: member })).status, 403)
  assert.equal((await call({ method: 'PATCH', url: `/api/members/${mia}`, body: { role: 'admin' }, cookie: owner })).body.role, 'admin')
  assert.equal((await call({ method: 'POST', url: '/api/invites', body: { role: 'member' }, cookie: member })).status, 200)
  const ownerId = (await call({ url: '/api/me', cookie: owner })).body.user.id
  assert.equal((await call({ method: 'DELETE', url: `/api/members/${ownerId}`, cookie: member })).status, 404)
  assert.equal((await call({ method: 'DELETE', url: `/api/members/${mia}`, cookie: owner })).status, 200)
  assert.equal((await call({ url: '/api/me', cookie: member })).status, 401)
})

test('admins see pending invite links and revoke them; a member can\'t; a removed person\'s email can be invited back', async () => {
  const member = (await call({ method: 'POST', url: '/api/members', body: { inviteToken: (await call({ method: 'POST', url: '/api/invites', body: { role: 'member' }, cookie: owner })).body.link.split('/invite/')[1], name: 'Sam', email: 'sam@example.com', password: PASSWORD } })).cookie
  const { body: invite } = await call({ method: 'POST', url: '/api/invites', body: { role: 'member' }, cookie: owner })
  const token = invite.link.split('/invite/')[1]
  const pending = (await call({ url: '/api/invites', cookie: owner })).body.data
  assert.ok(pending.some((each: { id: string; link?: string }) => each.id === invite.id && !each.link))
  assert.equal((await call({ url: '/api/invites', cookie: member })).status, 403)
  assert.equal((await call({ method: 'DELETE', url: `/api/invites/${invite.id}`, cookie: member })).status, 403)
  assert.equal((await call({ method: 'DELETE', url: `/api/invites/${invite.id}`, cookie: owner })).status, 200)
  assert.equal((await call({ url: `/api/invites/${token}` })).status, 410)
  const again = (await call({ method: 'POST', url: '/api/invites', body: { role: 'member' }, cookie: owner })).body.link.split('/invite/')[1]
  const back = await call({ method: 'POST', url: '/api/members', body: { inviteToken: again, name: 'Mia', email: 'mia@example.com', password: PASSWORD } })
  assert.deepEqual([back.status, back.body.email], [200, 'mia@example.com'])
})

test('sharing identifies a named server on enable and update, without replaying activity or restoring hostname sharing', async (t) => {
  const email = (await call({ url: '/api/me', cookie: owner })).body.user.email
  const before = config.eventsUrl
  const posts: { teamName?: string; ownerDomain?: string; label?: string; instance: string; events: { name: string }[] }[] = []
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    posts.push(JSON.parse(String(init.body)))
    return new Response(null, { status: 202 })
  })
  config.eventsUrl = 'https://events.invalid'
  t.after(async () => {
    config.eventsUrl = before
    await settings.setSharing(false)
    await settings.setTeamName('')
    await settings.setAddress('')
  })
  await settings.setAddress('https://hut.example.com:8443')
  const { cookie } = await call({ method: 'POST', url: '/api/auth/sign-in/email', body: { email, password: PASSWORD } })
  const save = async (body: object) => {
    const result = await call({ method: 'PATCH', url: '/api/settings', body, cookie })
    await track.flush()
    return result
  }
  assert.equal((await save({ name: 'Acme Labs', usageData: false })).body.name, 'Acme Labs')
  assert.equal((await save({ shareHostname: 'hut.example.com' })).status, 400)
  await track.identify({ startup: true })
  await track.event({ name: 'member_joined' })
  assert.equal(posts.length, 0)

  assert.equal((await save({ usageData: true })).body.shareHostname, false)
  assert.deepEqual(posts.flatMap(post => post.events.map(event => event.name)), ['server_identified'])
  assert.equal(posts[0].teamName, 'Acme Labs')
  assert.equal(posts[0].label, undefined)
  await track.identify({ startup: true })
  await track.identify({ startup: true })
  await track.flush()
  assert.equal(posts.length, 2)
  assert.equal(posts[1].teamName, 'Acme Labs')
  assert.equal((await save({ shareHostname: 'stale.example.com' })).status, 400)
  assert.equal((await save({ shareHostname: 'hut.example.com' })).body.shareHostname, true)
  assert.equal(posts[2].label, 'hut.example.com')
  assert.equal((await save({ usageData: false })).body.shareHostname, false)
  await save({ name: 'New team' })
  assert.equal(posts.length, 3)
  assert.equal((await save({ usageData: true })).body.shareHostname, false)
  assert.deepEqual([posts[3].teamName, posts[3].label], ['New team', undefined])
  await save({ name: '' })
  assert.equal(posts[4].teamName, undefined)
  assert.equal(posts[4].ownerDomain, undefined)
  await save({ usageData: false })
  const workEmail = 'private-owner@company.co.uk'
  await db.updateTable('account').set({ email: workEmail }).where('email', '=', email).execute()
  try {
    await track.identify({ startup: true })
    await track.flush()
    assert.equal(posts.length, 5)
    await save({ usageData: true })
    assert.equal(posts[5].ownerDomain, 'company.co.uk')
    assert.equal(posts[5].label, undefined)
    assert.doesNotMatch(JSON.stringify(posts), /private-owner/)
    await save({ name: 'Acme' })
    assert.equal(posts[6].teamName, 'Acme')
    assert.equal(posts[6].ownerDomain, undefined)
  } finally {
    await db.updateTable('account').set({ email }).where('email', '=', workEmail).execute()
  }
  assert.equal(new Set(posts.map(post => post.instance)).size, 1)
  assert.ok(!JSON.stringify(posts).includes(email))
})

test('an admin sets the team website as its origin; everyone signed in reads it on /api/me; empty clears it', async () => {
  const save = (website: string) => call({ method: 'PATCH', url: '/api/settings', body: { website }, cookie: owner })
  assert.equal((await save('example.com/pricing')).body.website, 'https://example.com')
  assert.equal((await call({ url: '/api/me', cookie: owner })).body.website, 'https://example.com')
  assert.equal((await save('not a site')).body.error.param, 'website')
  assert.equal((await save('')).body.website, null)
  assert.equal((await call({ url: '/api/me', cookie: owner })).body.website, null)
})

test('an admin names the team; everyone signed in reads it on /api/me; empty clears it', async () => {
  const save = (name: string) => call({ method: 'PATCH', url: '/api/settings', body: { name }, cookie: owner })
  assert.equal((await save('  Acme  ')).body.name, 'Acme')
  assert.equal((await call({ url: '/api/me', cookie: owner })).body.teamName, 'Acme')
  assert.equal((await save('x'.repeat(81))).status, 400)
  assert.equal((await save('')).body.name, null)
  assert.equal((await call({ url: '/api/me', cookie: owner })).body.teamName, null)
})

test('a person renames themselves on /api/me, 1 to 80 characters', async () => {
  const rename = (name: string) => call({ method: 'PATCH', url: '/api/me', body: { name }, cookie: owner })
  assert.equal((await rename(' Sam Rivera ')).body.user.name, 'Sam Rivera')
  assert.equal((await call({ url: '/api/me', cookie: owner })).body.user.name, 'Sam Rivera')
  assert.equal((await rename('   ')).status, 400)
  assert.equal((await rename('x'.repeat(81))).status, 400)
  assert.equal((await call({ method: 'PATCH', url: '/api/me', body: { name: 'Nobody' } })).status, 401)
})

test('sign-in settings protect the owner and keep a way to sign in', async () => {
  const save = (body: object, cookie = owner) => call({ method: 'PATCH', url: '/api/settings', body, cookie })
  const before = (await call({ url: '/api/settings', cookie: owner })).body
  assert.deepEqual([before.allowedDomains, before.passwordSignIn], [[], true])
  const member = (await call({ method: 'POST', url: '/api/auth/sign-in/email', body: { email: 'sam@example.com', password: PASSWORD } })).cookie
  assert.equal((await save({ allowedDomains: ['example.com'] }, member)).status, 403)
  for (const bad of ['https://example.com', '@example.com', '*.example.com', 'a..com', 'bad-.org', 'other.org']) {
    assert.equal((await save({ allowedDomains: [bad] })).status, 400)
  }
  assert.equal((await save({ passwordSignIn: false })).status, 409)
  const saved = await save({ googleClientId: 'example1234.apps.googleusercontent.com', googleClientSecret: 'example-secret', googleSignIn: true, passwordSignIn: false })
  assert.deepEqual([saved.body.google.signIn, saved.body.passwordSignIn], [true, false])
  assert.equal((await save({ googleSignIn: false })).status, 409)
  assert.equal((await call({ url: '/api/settings', cookie: owner })).body.google.signIn, true)
  assert.equal((await save({ passwordSignIn: true, googleSignIn: false })).status, 200)
})
