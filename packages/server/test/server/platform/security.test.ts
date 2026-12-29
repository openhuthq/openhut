import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import Fastify from 'fastify'
import websocket from '@fastify/websocket'
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { emit } from '../../../src/server/platform/events.ts'
import { answerErrors } from '../../../src/server/platform/http-error.ts'
import { clearLimits } from '../../../src/server/platform/rate-limit.ts'
import { enforceSecurity } from '../../../src/server/platform/security.ts'
import { webApp } from '../../../src/server/platform/web-app.ts'
import { seal, sha } from '../../../src/server/platform/secrets.ts'
import { settings } from '../../../src/server/platform/settings.ts'
import { adminController, backupController, healthController, updateController } from '../../../src/server/admin/admin-controller.ts'
import { botController, grantController } from '../../../src/server/bots/bot-controller.ts'
import { memoryController } from '../../../src/server/memory/routes.ts'
import { eventsController } from '../../../src/server/platform/events-controller.ts'
import { authController } from '../../../src/server/team/auth-controller.ts'
import { addressController, installSettingsController, inviteController, meController, ownerResetController, passwordResetController, peopleController, sessionController, setupController } from '../../../src/server/team/team-controller.ts'
import { phoneController, phoneSignInController } from '../../../src/server/team/phone-sign-in-controller.ts'
import { usageController } from '../../../src/server/team/usage-controller.ts'
import { templateController } from '../../../src/server/templates/template-controller.ts'
import { identity, identityController } from '../../../src/server/reply/identity.ts'
import { channelController } from '../../../src/plugins/channels/channel-controller.ts'
import { inbound } from '../../../src/plugins/channels/inbound.ts'
import { connectionController, connectionEventController } from '../../../src/plugins/connections/connection-controller.ts'
import { faceController } from '../../../src/plugins/github/faces.ts'
import { serverAppController } from '../../../src/plugins/github/server-app.ts'
import { plugins } from '../../../src/core/plugins.ts'
import { addPeople } from '../people.ts'

await migrate()
await addPeople([
  { id: 'usr_secown1', email: 'sec-owner@example.com', name: 'Owner', role: 'owner', removed_at: null },
  { id: 'usr_secmem1', email: 'sec-member@example.com', name: 'Member', role: 'member', removed_at: null },
  { id: 'usr_secuse1', email: 'sec-user@example.com', name: 'User', role: 'member', removed_at: null },
])
await db.updateTable('account').set({ two_factor_enabled: true }).where('id', '=', 'acc_usr_secown1').execute()
await db.insertInto('session').values([
  { id: 'ses_secown1', token_hash: sha('tok-sec-own'), account_id: 'acc_usr_secown1', expires_at: new Date(Date.now() + 600_000) },
  { id: 'ses_secmem1', token_hash: sha('tok-sec-mem'), account_id: 'acc_usr_secmem1', expires_at: new Date(Date.now() + 600_000) },
  { id: 'ses_secuse1', token_hash: sha('tok-sec-use'), account_id: 'acc_usr_secuse1', expires_at: new Date(Date.now() + 600_000) },
]).execute()
await db.insertInto('agent').values({
  id: 'ag_secpriv1', name: 'PrivateBot', owner_id: 'usr_secown1', shared: false, instructions: '# Private', model: 'claude:sonnet', net: 151, channel_key: seal('k'.repeat(48)),
}).execute()
await db.insertInto('agent_access').values({ agent_id: 'ag_secpriv1', member_id: 'usr_secuse1', kind: 'use' }).execute()
await db.insertInto('channel').values({
  id: 'ch_secpriv1', agent_id: 'ag_secpriv1', kind: 'slack', status: 'connected', account: 'team', owner_address: '', open: false, allowed: 'C0SEC1',
  secrets: seal(JSON.stringify({ botToken: 'xoxb-sec', signingSecret: 's'.repeat(32) })),
}).execute()
await db.insertInto('connection').values({
  id: 'cn_secown1', kind: 'postgres', name: 'Prod DB', account: 'prod', owner_id: 'usr_secown1', config: seal(JSON.stringify({ dsn: 'postgres://localhost/db' })),
}).execute()
await db.insertInto('tool_call').values({
  agent_id: 'ag_secpriv1', connection_id: 'cn_secown1', tool: 'postgres_query', reason: 'secret query', outcome: 'allowed', ms: 5, approved_by: null,
}).execute()

const OWN = { cookie: 'openhut_session=tok-sec-own' }
const MEM = { cookie: 'openhut_session=tok-sec-mem' }
const USE = { cookie: 'openhut_session=tok-sec-use' }

test('enforceSecurity rejects any route registered without config.security', async () => {
  const app = Fastify()
  enforceSecurity(app)
  assert.throws(() => {
    app.get('/unsecured', async () => ({ ok: true }))
  }, /missing config\.security/)
  await app.close()
})

test('every core and plugin controller registers routes with valid config.security', async (t) => {
  const app = Fastify()
  answerErrors(app)
  enforceSecurity(app)
  app.setValidatorCompiler(validatorCompiler)
  app.setSerializerCompiler(serializerCompiler)
  await app.register(websocket)
  await app.register(healthController, { prefix: '/health' })
  await app.register(meController, { prefix: '/api/me' })
  await app.register(usageController, { prefix: '/api/usage' })
  await app.register(setupController, { prefix: '/api/install' })
  await app.register(ownerResetController, { prefix: '/api/owner-resets' })
  await app.register(addressController, { prefix: '/api/address' })
  await app.register(backupController, { prefix: '/api/backups' })
  await app.register(peopleController, { prefix: '/api/members' })
  await app.register(sessionController, { prefix: '/api/sessions' })
  await app.register(inviteController, { prefix: '/api/invites' })
  await app.register(passwordResetController, { prefix: '/api/password-resets' })
  await app.register(authController)
  await app.register(phoneSignInController, { prefix: '/api/phone-codes' })
  await app.register(phoneController, { prefix: '/api/sessions' })
  await app.register(installSettingsController, { prefix: '/api/settings' })
  await app.register(botController, { prefix: '/api/bots' })
  await app.register(grantController, { prefix: '/api/grants' })
  await app.register(memoryController, { prefix: '/api/memory' })
  await app.register(templateController, { prefix: '/api/templates' })
  const served: Record<string, string[]> = {}
  for (const plugin of plugins()) {
    if (!plugin.routes) continue
    const routes = plugin.routes()
    for (const [prefix, controller] of Object.entries(routes)) await app.register(controller, { prefix })
    served[plugin.name] = Object.keys(routes)
  }
  await app.register(adminController, { prefix: '/api/admin' })
  await app.register(eventsController, { prefix: '/api/events' })
  await app.register(updateController, { prefix: '/api/updates' })
  await app.ready()
  await t.test('plugin URLs reach their handlers as the signed-in owner', async () => {
    assert.deepEqual(served.inbox, ['/api/briefings', '/api/routines', '/api/webhooks', '/inbox'])
    assert.deepEqual(served.chat, ['/api/threads', '/api/chat-identities'])
    assert.deepEqual(served.github, ['/api/bots', '/api/github-app'])
    assert.deepEqual(served.apps, ['/api/team-apps'])
    assert.deepEqual(served.artifacts, ['/api/artifacts', '/api/shared-artifacts', '/a'])
    assert.deepEqual(served.delegations, ['/api/delegations'])
    assert.equal(served.progress, undefined)
    assert.ok(served.connections.includes('/api/connection-access'))

    const get = async (url: string) => {
      const response = await app.inject({ url, headers: OWN })
      assert.equal(response.statusCode, 200, url + ' ' + response.body)
      return response.json()
    }
    for (const url of [
      '/api/briefings', '/api/routines?agentId=ag_secpriv1', '/api/webhooks?agentId=ag_secpriv1',
      '/api/threads?agentId=ag_secpriv1', '/api/delegations?parent=ag_secpriv1', '/api/connection-access?agentId=ag_secpriv1',
    ]) {
      assert.deepEqual(await get(url), { object: 'list', url: url.split('?')[0], hasMore: false, data: [] })
    }
    assert.deepEqual(await get('/api/bots/ag_secpriv1/face'), { object: 'agent_face', agentId: 'ag_secpriv1', sha256: null })
    assert.equal((await get('/api/github-app')).object, 'github_app')
    assert.deepEqual((await get('/api/team-apps')).apps, [])
    assert.deepEqual(await get('/api/artifacts?agent=ag_secpriv1'), [])
    const expired = await app.inject({ url: '/api/chat-identities/unknown' })
    assert.equal(expired.statusCode, 302)
    assert.ok(expired.headers.location?.endsWith('/?linked=expired'))
    const webhook = await app.inject({ method: 'POST', url: '/inbox/wh_missing1', payload: 'hello' })
    assert.equal(webhook.statusCode, 404)
    assert.match(webhook.json().error.message, /no webhook/)
    for (const url of ['/api/shared-artifacts/unknown', '/a/ar_missing1/invalid/index.html']) {
      const response = await app.inject({ url })
      assert.equal(response.statusCode, 404)
      assert.match(response.json().error.message, /artifact/)
    }
    assert.equal((await app.inject({ url: '/api/progress', headers: OWN })).statusCode, 404)
  })
  await app.close()
})

test('connection and tool-call IDORs are blocked for non-owning members', async () => {
  const app = Fastify()
  answerErrors(app)
  app.setValidatorCompiler(validatorCompiler)
  await app.register(connectionController, { prefix: '/api/connections' })
  await app.register(connectionEventController, { prefix: '/api/connection-events' })
  await app.ready()

  assert.equal((await app.inject({ method: 'PATCH', url: '/api/connections/cn_secown1', headers: MEM, payload: { dsn: 'postgres://evil/db' } })).statusCode, 403)
  assert.equal((await app.inject({ method: 'DELETE', url: '/api/connections/cn_secown1', headers: MEM })).statusCode, 403)
  const memEvents = await app.inject({ method: 'GET', url: '/api/connection-events?connectionId=cn_secown1', headers: MEM })
  assert.equal(memEvents.statusCode, 200)
  assert.deepEqual(memEvents.json().data, [])
  const ownEvents = await app.inject({ method: 'GET', url: '/api/connection-events?connectionId=cn_secown1', headers: OWN })
  assert.equal(ownEvents.json().data.length, 1)
  await app.close()
})

test('channel IDORs are blocked for members without bot visibility or ownership', async () => {
  const app = Fastify()
  answerErrors(app)
  app.setValidatorCompiler(validatorCompiler)
  await app.register(channelController, { prefix: '/api/channels' })
  await app.ready()

  assert.equal((await app.inject({ method: 'GET', url: '/api/channels/ch_secpriv1', headers: MEM })).statusCode, 404)
  assert.equal((await app.inject({ method: 'GET', url: '/api/channels/ch_secpriv1/conversations', headers: MEM })).statusCode, 403)
  assert.equal((await app.inject({ method: 'GET', url: '/api/channels/ch_secpriv1/conversations', headers: USE })).statusCode, 403)
  assert.equal((await app.inject({ method: 'GET', url: '/api/channels/ch_secpriv1', headers: USE })).statusCode, 200)
  await app.close()
})

test('bot face updates require ownership, non-admin /api/me cannot change team timezone, and members cannot see others 2FA status', async () => {
  const app = Fastify()
  answerErrors(app)
  app.setValidatorCompiler(validatorCompiler)
  await app.register(faceController, { prefix: '/api/bots' })
  await app.register(meController, { prefix: '/api/me' })
  await app.register(peopleController, { prefix: '/api/members' })
  await app.register(serverAppController, { prefix: '/api/github-app' })
  await app.ready()

  assert.equal((await app.inject({ method: 'PUT', url: '/api/bots/ag_secpriv1/face', headers: USE, payload: { png: 'AA==' } })).statusCode, 403)

  await app.inject({ method: 'GET', url: '/api/me', headers: { ...MEM, 'openhut-time-zone': 'America/New_York' } })
  assert.equal(settings.timeZoneSet(), false)
  await app.inject({ method: 'GET', url: '/api/me', headers: { ...OWN, 'openhut-time-zone': 'America/New_York' } })
  assert.equal(settings.timeZone(), 'America/New_York')
  await app.inject({ method: 'GET', url: '/api/me', headers: { ...OWN, 'openhut-time-zone': 'Asia/Amman' } })
  assert.equal(settings.timeZone(), 'America/New_York', 'an admin somewhere else doesn’t move everyone’s routines')

  const asMember = (await app.inject({ method: 'GET', url: '/api/members', headers: MEM })).json().data as { id: string; twoFactor?: boolean }[]
  assert.equal(asMember.find((person) => person.id === 'usr_secown1')?.twoFactor, undefined)
  const asOwner = (await app.inject({ method: 'GET', url: '/api/members', headers: OWN })).json().data as { id: string; twoFactor?: boolean }[]
  assert.equal(asOwner.find((person) => person.id === 'usr_secown1')?.twoFactor, true)
  await app.close()
})

test('chat-identity linking requires explicit CSRF-protected POST, never mutating on GET', async () => {
  const app = Fastify()
  answerErrors(app)
  app.setValidatorCompiler(validatorCompiler)
  await app.register(identityController, { prefix: '/api/chat-identities' })
  await app.ready()

  const code = identity.linkUrl({ platform: 'discord', id: 'disc_sec1' }).split('/').at(-1)!
  const getRes = await app.inject({ method: 'GET', url: `/api/chat-identities/${code}`, headers: MEM })
  assert.equal(getRes.statusCode, 200)
  assert.match(String(getRes.headers['content-type']), /text\/html/)
  assert.equal(await identity.memberOf({ platform: 'discord', id: 'disc_sec1' }), undefined)

  const noCsrf = await app.inject({ method: 'POST', url: `/api/chat-identities/${code}`, headers: MEM, payload: { csrf: 'wrong' } })
  assert.equal(noCsrf.statusCode, 403)
  assert.equal(await identity.memberOf({ platform: 'discord', id: 'disc_sec1' }), undefined)

  const csrfCookie = [getRes.headers['set-cookie'] ?? []].flat().map(String).find((each) => each.startsWith('openhut_link_csrf='))!.split(';')[0]!
  const csrf = csrfCookie.split('=')[1]!
  const ok = await app.inject({
    method: 'POST',
    url: `/api/chat-identities/${code}`,
    headers: { cookie: `${MEM.cookie}; ${csrfCookie}` },
    payload: { csrf },
  })
  assert.equal(ok.statusCode, 302)
  assert.equal((await identity.memberOf({ platform: 'discord', id: 'disc_sec1' }))?.id, 'usr_secmem1')
  await app.close()
})

test('auth OTP, 2FA verify across rotating IPs, trailing-slash sign-in, and separate reset buckets are rate limited', async () => {
  clearLimits('')
  const app = Fastify()
  answerErrors(app)
  app.setValidatorCompiler(validatorCompiler)
  await app.register(authController)
  await app.register(passwordResetController, { prefix: '/api/password-resets' })
  await app.ready()

  for (let i = 0; i < 3; i++) {
    const res = await app.inject({ method: 'POST', url: '/api/auth/two-factor/send-otp', headers: { cookie: 'openhut.two_factor=challenge-a' }, remoteAddress: `10.50.0.${i + 1}`, payload: {} })
    assert.notEqual(res.statusCode, 429)
  }
  const blockedSend = await app.inject({ method: 'POST', url: '/api/auth/two-factor/send-otp', headers: { cookie: 'openhut.two_factor=challenge-a' }, remoteAddress: '10.50.0.99', payload: {} })
  assert.equal(blockedSend.statusCode, 429)

  for (let i = 0; i < 15; i++) {
    const res = await app.inject({ method: 'POST', url: '/api/auth/two-factor/verify-totp', headers: { cookie: 'openhut.two_factor=challenge-b' }, remoteAddress: `10.51.0.${i + 1}`, payload: { code: '000000' } })
    assert.notEqual(res.statusCode, 429)
  }
  const blockedVerify = await app.inject({ method: 'POST', url: '/api/auth/two-factor/verify-totp', headers: { cookie: 'openhut.two_factor=challenge-b' }, remoteAddress: '10.51.0.99', payload: { code: '000000' } })
  assert.equal(blockedVerify.statusCode, 429)

  for (let i = 0; i < 5; i++) {
    const res = await app.inject({ method: 'POST', url: '/api/auth/email-otp/send-verification-otp', remoteAddress: `10.52.0.${i + 1}`, payload: { email: i % 2 === 0 ? '  Race@Example.com ' : 'race@example.com', type: 'sign-in' } })
    assert.notEqual(res.statusCode, 429)
  }
  const blockedOtpSend = await app.inject({ method: 'POST', url: '/api/auth/email-otp/send-verification-otp', remoteAddress: '10.52.0.99', payload: { email: 'race@example.com', type: 'sign-in' } })
  assert.equal(blockedOtpSend.statusCode, 429)

  for (let i = 0; i < 10; i++) {
    await app.inject({ method: 'POST', url: '/api/auth/sign-in/email/', remoteAddress: '10.53.0.1', payload: { email: 'nobody@example.com', password: 'wrong password!' } })
  }
  const blockedSlash = await app.inject({ method: 'POST', url: '/api/auth/sign-in/email/', remoteAddress: '10.53.0.1', payload: { email: 'nobody@example.com', password: 'wrong password!' } })
  assert.equal(blockedSlash.statusCode, 429)

  for (let i = 0; i < 5; i++) {
    await app.inject({ method: 'POST', url: '/api/password-resets', remoteAddress: '10.54.0.1', payload: { email: 'nobody@example.com' } })
  }
  assert.equal((await app.inject({ method: 'POST', url: '/api/password-resets', remoteAddress: '10.54.0.1', payload: { email: 'nobody@example.com' } })).statusCode, 429)
  assert.notEqual((await app.inject({ method: 'PATCH', url: '/api/password-resets', remoteAddress: '10.54.0.1', payload: { token: 'bad', password: 'correct horse battery' } })).statusCode, 429)
  await app.close()
})

test('Slack url_verification requires a valid Slack signature', async () => {
  await assert.rejects(
    inbound.slack({ botId: 'ag_secpriv1', headers: {}, body: Buffer.from(JSON.stringify({ type: 'url_verification', challenge: 'evil' })) }),
    (err: { status: number }) => err.status === 401,
  )
  const raw = JSON.stringify({ type: 'url_verification', challenge: 'good' })
  const ts = Math.floor(Date.now() / 1000)
  const sig = `v0=${createHmac('sha256', 's'.repeat(32)).update(`v0:${ts}:${raw}`).digest('hex')}`
  assert.deepEqual(
    await inbound.slack({ botId: 'ag_secpriv1', headers: { 'x-slack-request-timestamp': String(ts), 'x-slack-signature': sig }, body: Buffer.from(raw) }),
    { challenge: 'good' },
  )
})

test('WebSocket /api/events does not leak private bot or admin events to unauthorized members', async () => {
  const app = Fastify()
  answerErrors(app)
  await app.register(websocket)
  await app.register(eventsController, { prefix: '/api/events' })
  await app.ready()

  const memEvents: { type: string; data?: { id?: string } }[] = []
  const ownEvents: { type: string; data?: { id?: string } }[] = []
  const memWs = await app.injectWS('/api/events', { headers: MEM }, { onInit: (s) => s.on('message', (d) => { const m = JSON.parse(String(d)); if (m.object === 'event') memEvents.push(m) }) })
  const ownWs = await app.injectWS('/api/events', { headers: OWN }, { onInit: (s) => s.on('message', (d) => { const m = JSON.parse(String(d)); if (m.object === 'event') ownEvents.push(m) }) })
  for (let i = 0; i < 100 && (!memEvents.length || !ownEvents.length); i++) await new Promise((r) => setTimeout(r, 10))

  emit({ name: 'agent.updated', target: { type: 'agent', id: 'ag_secpriv1' } })
  emit({ name: 'thread.updated', target: { type: 'thread', id: 'th_secpriv1', agentId: 'ag_secpriv1' } })
  emit({ name: 'invite.created', target: { type: 'invite', id: 'inv_secpriv1' } })
  for (let i = 0; i < 100 && ownEvents.length < 4; i++) await new Promise((r) => setTimeout(r, 10))

  assert.deepEqual(ownEvents.slice(1).map((e) => e.type), ['agent.updated', 'thread.updated', 'invite.created'])
  assert.deepEqual(memEvents.slice(1), [])
  memWs.terminate()
  ownWs.terminate()
  await app.close()
})

test('enforceSecurity allows unmatched routes to reach setNotFoundHandler (webApp and 404s)', async () => {
  const app = Fastify()
  answerErrors(app)
  enforceSecurity(app)
  app.setNotFoundHandler(webApp)
  await app.ready()

  const apiMissing = await app.inject({ method: 'GET', url: '/api/does-not-exist' })
  assert.equal(apiMissing.statusCode, 404)

  const spa = await app.inject({ method: 'GET', url: '/settings/models?open=antigravity' })
  assert.notEqual(spa.statusCode, 500)
  await app.close()
})
