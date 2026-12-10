import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import Fastify from 'fastify'
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { answerErrors } from '../../../src/server/platform/http-error.ts'
import { hashPassword, sha } from '../../../src/server/platform/secrets.ts'
import { settings } from '../../../src/server/platform/settings.ts'
import { smtp } from '../../../src/server/integrations/smtp/smtp.ts'
import { authController } from '../../../src/server/team/auth-controller.ts'
import { inviteController, meController, peopleController, sessionController } from '../../../src/server/team/team-controller.ts'
import { teamService } from '../../../src/server/team/team-service.ts'
import { addPeople } from '../people.ts'

await migrate()
await settings.setSmtp({ host: 'smtp.example.com', port: 465, user: 'u', password: 'p', from: 'hut@example.com' })
const mails: { to: string; text: string }[] = []
mock.method(smtp, 'send', async ({ to, text }: { to: string; text: string }) => { mails.push({ to, text }) })
const PASSWORD = 'correct horse battery'
await addPeople([
  { id: 'usr_authown1', email: 'own@example.com', role: 'owner', pass: await hashPassword(PASSWORD) },
  { id: 'usr_authmem1', email: 'mem@example.com', role: 'member', pass: await hashPassword(PASSWORD) },
])
await db.insertInto('account').values({ id: 'acc_stranger', email: 'stranger@example.com' }).execute()

const app = Fastify()
answerErrors(app)
app.setValidatorCompiler(validatorCompiler)
app.setSerializerCompiler(serializerCompiler)
await app.register(authController)
await app.register(meController, { prefix: '/api/me' })
await app.register(peopleController, { prefix: '/api/members' })
await app.register(sessionController, { prefix: '/api/sessions' })
await app.register(inviteController, { prefix: '/api/invites' })
await app.ready()
test.after(() => app.close())

const ORIGIN = 'http://127.0.0.1:8787'
const jar = (cookies: string[], set: string[]) => [...cookies.filter((each) => !set.some((one) => one.split('=')[0] === each.split('=')[0])), ...set.map((one) => one.split(';')[0]!)].filter((one) => !one.endsWith('='))
let ip = 0
async function call({ url, body, cookies = [], method = body ? 'POST' : 'GET' }: { url: string; body?: object; cookies?: string[]; method?: string }) {
  const res = await app.inject({ method: method as 'POST', url, payload: body, headers: { origin: ORIGIN, cookie: cookies.join('; '), ...body && { 'content-type': 'application/json' } }, remoteAddress: `10.1.0.${++ip}` })
  const set = [res.headers['set-cookie'] ?? []].flat().map(String)
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body.startsWith('{') ? res.body : '{}') as Record<string, unknown> : {}, location: res.headers.location, cookies: jar(cookies, set) }
}

function totp(uri: string): string {
  const secret = new URL(uri).searchParams.get('secret') ?? ''
  const bits = [...secret.toUpperCase()].map((char) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(char).toString(2).padStart(5, '0')).join('')
  const key = Buffer.from(bits.match(/.{8}/g)!.map((byte) => parseInt(byte, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)))
  const hash = createHmac('sha1', key).update(counter).digest()
  const offset = hash[hash.length - 1]! & 15
  return String((hash.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0')
}

const signIn = (email: string, cookies: string[] = []) => call({ url: '/api/auth/sign-in/email', body: { email, password: PASSWORD }, cookies })
let uri = ''
let backup: string[] = []

test('a password signs in; a wrong one and a stranger don’t', async () => {
  const ok = await signIn('own@example.com')
  assert.equal(ok.status, 200)
  assert.equal((await call({ url: '/api/me', cookies: ok.cookies })).status, 200)
  assert.equal((await call({ url: '/api/auth/sign-in/email', body: { email: 'own@example.com', password: 'nope nope nope' } })).status, 401)
  assert.equal((await call({ url: '/api/auth/sign-in/email', body: { email: 'stranger@example.com', password: PASSWORD } })).status, 401)
})

test('turning 2FA on asks for the password, then a code; the next sign-in needs a code or a backup code', async () => {
  const { cookies } = await signIn('own@example.com')
  assert.equal((await call({ url: '/api/auth/two-factor/enable', body: { password: 'wrong password!' }, cookies })).status, 400)
  const enabled = await call({ url: '/api/auth/two-factor/enable', body: { password: PASSWORD }, cookies })
  uri = String(enabled.body.totpURI)
  backup = enabled.body.backupCodes as string[]
  assert.match(uri, /^otpauth:\/\/totp\/OpenHut:own%40example\.com\?secret=/)
  assert.equal(backup.length, 10)
  assert.equal((await call({ url: '/api/auth/two-factor/verify-totp', body: { code: totp(uri) }, cookies })).status, 200)
  assert.equal((await db.selectFrom('account').select('two_factor_enabled').where('email', '=', 'own@example.com').executeTakeFirstOrThrow()).two_factor_enabled, true)

  const pending = await signIn('own@example.com')
  assert.equal(pending.body.twoFactorRedirect, true)
  assert.equal((await call({ url: '/api/me', cookies: pending.cookies })).status, 401)
  assert.equal((await call({ url: '/api/auth/two-factor/verify-totp', body: { code: '000000' }, cookies: pending.cookies })).status, 401)
  const done = await call({ url: '/api/auth/two-factor/verify-totp', body: { code: totp(uri) }, cookies: pending.cookies })
  assert.equal(done.status, 200)
  assert.equal((await call({ url: '/api/me', cookies: done.cookies })).status, 200)

  const lost = await signIn('own@example.com')
  const viaBackup = await call({ url: '/api/auth/two-factor/verify-backup-code', body: { code: backup[0] }, cookies: lost.cookies })
  assert.equal((await call({ url: '/api/me', cookies: viaBackup.cookies })).status, 200)
  const again = await signIn('own@example.com')
  assert.notEqual((await call({ url: '/api/auth/two-factor/verify-backup-code', body: { code: backup[0] }, cookies: again.cookies })).status, 200)
})

test('a magic link signs a team member in once, and still asks for the 2FA code; a stranger gets no session', async () => {
  mails.length = 0
  assert.equal((await call({ url: '/api/auth/sign-in/magic-link', body: { email: 'mem@example.com', callbackURL: '/' } })).status, 200)
  const link = new URL(/https?:\/\/\S+/.exec(mails[0]?.text ?? '')![0])
  const opened = await call({ url: `${link.pathname}${link.search}` })
  assert.equal(opened.status, 302)
  assert.equal((await call({ url: '/api/me', cookies: opened.cookies })).status, 200)
  assert.equal((await call({ url: `${link.pathname}${link.search}` })).cookies.length, 0)

  mails.length = 0
  await call({ url: '/api/auth/sign-in/magic-link', body: { email: 'own@example.com', callbackURL: '/' } })
  const ownLink = new URL(/https?:\/\/\S+/.exec(mails[0]?.text ?? '')![0])
  const asked = await call({ url: `${ownLink.pathname}${ownLink.search}` })
  assert.equal(asked.location, '/two-factor')
  assert.equal((await call({ url: '/api/me', cookies: asked.cookies })).status, 401)
  const done = await call({ url: '/api/auth/two-factor/verify-totp', body: { code: totp(uri) }, cookies: asked.cookies })
  assert.equal((await call({ url: '/api/me', cookies: done.cookies })).status, 200)

  mails.length = 0
  await call({ url: '/api/auth/sign-in/magic-link', body: { email: 'stranger@example.com', callbackURL: '/' } })
  const strange = mails[0] ? new URL(/https?:\/\/\S+/.exec(mails[0].text)![0]) : undefined
  if (strange) assert.equal((await call({ url: '/api/me', cookies: (await call({ url: `${strange.pathname}${strange.search}` })).cookies })).status, 401)
})

test('an admin turns a member’s 2FA off; the owner reset turns the owner’s off too', async () => {
  const { cookies } = await signIn('mem@example.com')
  const enabled = await call({ url: '/api/auth/two-factor/enable', body: { password: PASSWORD }, cookies })
  const on = await call({ url: '/api/auth/two-factor/verify-totp', body: { code: totp(String(enabled.body.totpURI)) }, cookies })
  assert.equal((await call({ method: 'DELETE', url: '/api/members/usr_authown1/two-factor', cookies: on.cookies })).status, 403)
  const own = await call({ url: '/api/auth/two-factor/verify-backup-code', body: { code: backup[1] }, cookies: (await signIn('own@example.com')).cookies })
  const reset = await call({ method: 'DELETE', url: '/api/members/usr_authmem1/two-factor', cookies: own.cookies })
  assert.equal(reset.status, 200)
  assert.equal((await signIn('mem@example.com')).body.twoFactorRedirect, undefined)

  await teamService.resetOwner({ password: 'a brand new password' })
  const after = await call({ url: '/api/auth/sign-in/email', body: { email: 'own@example.com', password: 'a brand new password' } })
  assert.deepEqual([after.status, after.body.twoFactorRedirect], [200, undefined])
})

test('an old openhut_session cookie keeps working, and signing out ends it', async () => {
  await db.insertInto('session').values({ id: 'ses_legacy01', token_hash: sha('ohs_old'), account_id: 'acc_usr_authmem1', expires_at: new Date(Date.now() + 60_000) }).execute()
  assert.equal((await call({ url: '/api/me', cookies: ['openhut_session=ohs_old'] })).status, 200)
  await call({ method: 'DELETE', url: '/api/sessions/current', cookies: ['openhut_session=ohs_old'] })
  assert.equal((await call({ url: '/api/me', cookies: ['openhut_session=ohs_old'] })).status, 401)
})

test('an invite with an email is mailed and listed with that email', async () => {
  mails.length = 0
  const own = await call({ url: '/api/auth/sign-in/email', body: { email: 'own@example.com', password: 'a brand new password' } })
  const invite = await call({ url: '/api/invites', body: { role: 'member', email: 'Sam@Example.com' }, cookies: own.cookies })
  assert.equal(invite.body.email, 'sam@example.com')
  assert.equal(mails[0]?.to, 'sam@example.com')
  assert.ok(mails[0]?.text.includes(String(invite.body.link)))
})
