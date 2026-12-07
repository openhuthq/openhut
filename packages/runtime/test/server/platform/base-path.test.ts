import { test } from 'node:test'
import assert from 'node:assert/strict'
import Fastify from 'fastify'
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod'
import { addressOf, basePath, cookieName, publicAddress, sitePath } from '../../../src/server/platform/address.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { answerErrors } from '../../../src/server/platform/http-error.ts'
import { settings } from '../../../src/server/platform/settings.ts'
import { underBase } from '../../../src/server/platform/web-app.ts'
import { googleStateCookie, sessionToken, setSessionCookie } from '../../../src/server/team/identity.ts'
import { phoneSignInController } from '../../../src/server/team/phone-sign-in-controller.ts'
import { returnPath, teamService } from '../../../src/server/team/team-service.ts'
import { addPeople } from '../people.ts'

await migrate()
await addPeople({ id: 'usr_baseown', email: 'base@example.com', role: 'owner' })
const owner = { id: 'usr_baseown', email: 'base@example.com', role: 'owner' as const }
const app = Fastify()
answerErrors(app)
app.setValidatorCompiler(validatorCompiler)
app.setSerializerCompiler(serializerCompiler)
await app.register(phoneSignInController, { prefix: '/api/phone-sign-ins' })
app.get('/session', async (req, reply) => {
  setSessionCookie({ reply, token: 'ohs_new' })
  return { token: sessionToken(req) ?? null }
})
await app.ready()
test.after(() => app.close())

const INDEX = '<!doctype html><html><head><meta charset="utf-8"><link rel="icon" href="/favicon.svg"><script type="module" src="/assets/index-abc.js"></script><link rel="stylesheet" href="//cdn.example.com/x.css"></head><body></body></html>'

test('at the root nothing changes: same cookies, same paths, same links', async () => {
  await settings.setAddress('https://agents.example.com')
  assert.deepEqual([basePath(), sitePath('/login'), cookieName('openhut_session')], ['', '/login', 'openhut_session'])
  const res = await app.inject({ url: '/session', headers: { cookie: 'openhut_session=ohs_old' } })
  assert.equal(String(res.headers['set-cookie']), 'openhut_session=ohs_new; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000; Secure')
  assert.equal(res.json().token, 'ohs_old')
  assert.equal(googleStateCookie({ value: 's', maxAge: 600 }), 'openhut_google_state=s; HttpOnly; SameSite=Lax; Path=/api/google-sign-in; Max-Age=600; Secure')
  assert.equal((await app.inject({ url: '/api/phone-sign-ins/ohp_nope' })).headers.location, '/login?error=phone')
  assert.match((await teamService.createInvite({ actor: owner, role: 'member' })).link ?? '', /^https:\/\/agents\.example\.com\/invite\/ohi_/)
})

test('under a path every cookie, redirect and link carries it, and two organizations never share a cookie', async () => {
  assert.equal(addressOf('https://cloud.openhut.dev/acme/'), 'https://cloud.openhut.dev/acme')
  await settings.setAddress(addressOf('https://cloud.openhut.dev/acme/'))
  assert.deepEqual([publicAddress(), basePath(), sitePath('/login')], ['https://cloud.openhut.dev/acme', '/acme', '/acme/login'])
  assert.deepEqual([returnPath('/agents/ag_x'), returnPath('/acme/agents/ag_x')].map(sitePath), ['/acme/agents/ag_x', '/acme/agents/ag_x'])
  const res = await app.inject({ url: '/session', headers: { cookie: 'openhut_session=ohs_root; openhut_session_beta=ohs_beta; openhut_session_acme=ohs_acme' } })
  assert.equal(String(res.headers['set-cookie']), 'openhut_session_acme=ohs_new; HttpOnly; SameSite=Strict; Path=/acme/; Max-Age=2592000; Secure')
  assert.equal(res.json().token, 'ohs_acme')
  assert.equal(googleStateCookie({ value: 's', maxAge: 600 }), 'openhut_google_state_acme=s; HttpOnly; SameSite=Lax; Path=/acme/api/google-sign-in; Max-Age=600; Secure')
  assert.equal((await app.inject({ url: '/api/phone-sign-ins/ohp_nope' })).headers.location, '/acme/login?error=phone')
  assert.match((await teamService.createInvite({ actor: owner, role: 'member' })).link ?? '', /^https:\/\/cloud\.openhut\.dev\/acme\/invite\/ohi_/)
  assert.equal(underBase({ html: INDEX, base: '/acme' }), '<!doctype html><html><head><base href="/acme/"><meta charset="utf-8"><link rel="icon" href="/acme/favicon.svg"><script type="module" src="/acme/assets/index-abc.js"></script><link rel="stylesheet" href="//cdn.example.com/x.css"></head><body></body></html>')
  assert.equal(underBase({ html: '<head><base href="/"></head>', base: '/acme' }), '<head><base href="/acme/"></head>')
})
