import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import Fastify from 'fastify'
import { sql } from 'kysely'
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { answerErrors } from '../../../src/server/platform/http-error.ts'
import { hashPassword, sha } from '../../../src/server/platform/secrets.ts'
import { settings } from '../../../src/server/platform/settings.ts'
import { smtp } from '../../../src/server/integrations/smtp/smtp.ts'
import { authController } from '../../../src/server/team/auth-controller.ts'
import { installSettingsController, passwordResetController, setupController, inviteController, meController, peopleController, sessionController } from '../../../src/server/team/team-controller.ts'
import { teamService } from '../../../src/server/team/team-service.ts'
import { addPeople } from '../people.ts'

await migrate()
await settings.setSmtp({ host: 'smtp.example.com', port: 465, user: 'u', password: 'p', from: 'hut@example.com' })
type Mail = Parameters<typeof smtp.send>[0]
const mails: Mail[] = []
mock.method(smtp, 'send', async (mail: Mail) => { mails.push(mail) })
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
await app.register(installSettingsController, { prefix: '/api/settings' })
await app.register(setupController, { prefix: '/api/install' })
await app.register(passwordResetController, { prefix: '/api/password-resets' })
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
  assert.equal(mails[0].server.from, 'hut@example.com')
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

const sendCode = async (email: string) => {
  mails.length = 0
  const sent = await call({ url: '/api/auth/email-otp/send-verification-otp', body: { email, type: 'sign-in' } })
  return { status: sent.status, code: /^(\d{6}) is your OpenHut sign-in code/.exec(mails[0]?.text ?? '')?.[1] ?? '' }
}
const enterCode = (email: string, otp: string) => call({ url: '/api/auth/sign-in/email-otp', body: { email, otp } })

test('an emailed code signs a member in once, and still asks for the 2FA code; a stranger to the hut gets no code', async () => {
  const { status, code } = await sendCode('mem@example.com')
  assert.equal(status, 200)
  assert.match(code, /^\d{6}$/)
  const signed = await enterCode('mem@example.com', code)
  assert.equal(signed.status, 200)
  assert.equal((await call({ url: '/api/me', cookies: signed.cookies })).status, 200)
  assert.notEqual((await enterCode('mem@example.com', code)).status, 200)

  const asked = await enterCode('own@example.com', (await sendCode('own@example.com')).code)
  assert.equal(asked.body.twoFactorRedirect, true)
  assert.equal((await call({ url: '/api/me', cookies: asked.cookies })).status, 401)
  const done = await call({ url: '/api/auth/two-factor/verify-totp', body: { code: totp(uri) }, cookies: asked.cookies })
  assert.equal((await call({ url: '/api/me', cookies: done.cookies })).status, 200)

  assert.equal((await sendCode('nobody@example.com')).code, '')
})

test('a code takes 5 wrong tries, then stops working; an expired code fails', async () => {
  const { code } = await sendCode('mem@example.com')
  const wrong = code === '000000' ? '111111' : '000000'
  for (let i = 0; i < 5; i++) assert.equal((await enterCode('mem@example.com', wrong)).status, 400)
  assert.notEqual((await enterCode('mem@example.com', code)).status, 200)

  const late = await sendCode('mem@example.com')
  await sql`update auth_verification set expires_at = now() - interval '1 second' where identifier = 'sign-in-otp-mem@example.com'`.execute(db)
  assert.notEqual((await enterCode('mem@example.com', late.code)).status, 200)
})

test('one email gets at most 5 codes', async () => {
  for (let i = 0; i < 5; i++) assert.equal((await sendCode('stranger@example.com')).status, 200)
  assert.equal((await sendCode('stranger@example.com')).status, 429)
})

test('inviting an email that is already on the team says so and sends nothing', async () => {
  const before = mails.length
  await assert.rejects(teamService.createInvite({ actor: { id: 'usr_authown1', email: 'own@example.com', role: 'owner' }, role: 'member', email: 'mem@example.com' }), /mem@example\.com is already on the team/)
  assert.equal(mails.length, before)
})

test('an admin turns a member’s 2FA off, never the owner’s; the owner reset turns the owner’s off too', async () => {
  const { cookies } = await signIn('mem@example.com')
  const enabled = await call({ url: '/api/auth/two-factor/enable', body: { password: PASSWORD }, cookies })
  const on = await call({ url: '/api/auth/two-factor/verify-totp', body: { code: totp(String(enabled.body.totpURI)) }, cookies })
  assert.equal((await call({ method: 'DELETE', url: '/api/members/usr_authown1/two-factor', cookies: on.cookies })).status, 403)
  const own = await call({ url: '/api/auth/two-factor/verify-backup-code', body: { code: backup[1] }, cookies: (await signIn('own@example.com')).cookies })
  const reset = await call({ method: 'DELETE', url: '/api/members/usr_authmem1/two-factor', cookies: own.cookies })
  await assert.rejects(teamService.resetTwoFactor({ actor: { id: 'usr_authmem1', email: 'mem@example.com', role: 'admin' }, id: 'usr_authown1' }), /Only the owner can turn off/)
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

test('only exact allowed domains can start a session, including with an earlier email code', async () => {
  const email = 'sam@sub.example.com'
  await addPeople({ id: 'usr_authsub1', email, role: 'member', pass: await hashPassword(PASSWORD) })
  const before = await signIn(email)
  assert.equal(before.status, 200)
  const { code } = await sendCode(email)
  await addPeople({ id: 'usr_policy01', email: 'policy@example.com', role: 'admin', pass: await hashPassword(PASSWORD) })
  const own = await signIn('policy@example.com')
  const save = (allowedDomains: string[]) => call({ method: 'PATCH', url: '/api/settings', body: { allowedDomains }, cookies: own.cookies })
  const saved = await save([' EXAMPLE.com ', 'example.com', 'other.org'])
  assert.deepEqual(saved.body.allowedDomains, ['example.com', 'other.org'])
  assert.equal((await call({ url: '/api/install' })).body.allowedDomains, undefined)
  assert.equal((await call({ url: '/api/me', cookies: before.cookies })).status, 200)
  assert.equal((await signIn(email)).status, 403)
  assert.equal((await enterCode(email, code)).status, 403)
  mails.length = 0
  for (const outside of [email, 'sam@notexample.com', 'sam@example.com.net']) {
    assert.equal((await call({ url: '/api/auth/sign-in/magic-link', body: { email: outside } })).status, 403)
  }
  assert.equal(mails.length, 0)
  assert.equal((await signIn('mem@example.com')).status, 200)
  await save([])
  assert.equal((await signIn(email)).status, 200)
})

test('passwordless teams use email links, including after an invite, with no password or reset shortcut', async () => {
  await addPeople({ id: 'usr_policy01', email: 'policy@example.com', role: 'admin', pass: await hashPassword(PASSWORD) })
  const own = await signIn('policy@example.com')
  const save = (passwordSignIn: boolean) => call({ method: 'PATCH', url: '/api/settings', body: { passwordSignIn, allowedDomains: passwordSignIn ? [] : ['example.com'] }, cookies: own.cookies })
  assert.equal((await save(false)).status, 200)
  const setup = (await call({ url: '/api/install' })).body
  assert.deepEqual([setup.passwordSignIn, setup.passwordReset, setup.emailSignIn], [false, false, true])
  assert.equal((await signIn('mem@example.com')).body.code, 'EMAIL_PASSWORD_DISABLED')
  assert.equal((await call({ url: '/api/password-resets', body: { email: 'mem@example.com' } })).status, 403)
  assert.equal((await call({ url: '/api/password-resets', method: 'PATCH', body: { token: 'old', password: PASSWORD } })).status, 403)
  const invite = await call({ url: '/api/invites', body: { role: 'member' }, cookies: own.cookies })
  const join = (email: string, password?: string) => call({ url: '/api/members', body: { inviteToken: String(invite.body.link).split('/').at(-1), name: 'Sol', email, password } })
  assert.equal((await join('sol@outside.org')).status, 403)
  assert.equal((await join('sol@example.com', PASSWORD)).status, 403)
  const joined = await join('sol@example.com')
  assert.equal(joined.status, 200)
  assert.deepEqual(joined.cookies, [])
  mails.length = 0
  assert.equal((await call({ url: '/api/auth/sign-in/magic-link', body: { email: 'sol@example.com', callbackURL: '/' } })).status, 200)
  const link = new URL(/https?:\/\/\S+/.exec(mails[0]!.text)![0])
  const opened = await call({ url: link.pathname + link.search })
  assert.equal((await call({ url: '/api/me', cookies: opened.cookies })).status, 200)
  assert.equal((await save(true)).status, 200)
  assert.equal((await signIn('mem@example.com')).status, 200)
})

const google = (email: string, sub: string) => mock.method(globalThis, 'fetch', async () => {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const now = Math.floor(Date.now() / 1000)
  const idToken = `${part({ alg: 'RS256', kid: 'k' })}.${part({ iss: 'https://accounts.google.com', aud: 'id', sub, email, email_verified: true, iat: now, exp: now + 600 })}.c2ln`
  return Response.json({ access_token: 'at', id_token: idToken, expires_in: 600, token_type: 'Bearer' })
})
async function withGoogle(email: string, sub: string) {
  const start = await call({ url: '/api/google-sign-in' })
  const state = new URL(String(start.location)).searchParams.get('state')
  const fake = google(email, sub)
  try {
    return await call({ url: `/api/google-sign-in/callback?code=c&state=${state}`, cookies: start.cookies })
  } finally {
    fake.mock.restore()
  }
}
const NEW_PASSWORD = 'a different password'
let admin: string[] = []
const invite = async (email?: string) => String((await call({ url: '/api/invites', body: { role: 'member', ...email && { email } }, cookies: admin })).body.link).split('/invite/')[1]!
const join = (inviteToken: string, email: string, password?: string, cookies?: string[]) => call({ url: '/api/members', body: { inviteToken, name: 'Pat', email, password }, cookies })
const signInWith = (email: string, password: string) => call({ url: '/api/auth/sign-in/email', body: { email, password } })
const errorOf = (res: { status: number; body: Record<string, unknown> }) => [res.status, (res.body.error as { message?: string } | undefined)?.message]
const memberId = async (email: string) => (await db.selectFrom('member').innerJoin('account', 'account.id', 'member.account_id').select('member.id').where('email', '=', email).where('removed_at', 'is', null).executeTakeFirstOrThrow()).id
const remove = async (email: string) => assert.equal((await call({ method: 'DELETE', url: `/api/members/${await memberId(email)}`, cookies: admin })).status, 200)
let pat: string[] = []

test('Google links an invited account that never proved its email', async () => {
  await settings.setGoogleClient({ id: 'id.apps.googleusercontent.com', secret: 'google-secret' })
  await settings.setSignIn({ google: true, password: true, domains: [] })
  await addPeople({ id: 'usr_inviter1', email: 'inviter@example.com', role: 'admin', pass: await hashPassword(PASSWORD) })
  admin = (await signIn('inviter@example.com')).cookies
  const joined = await join(await invite(), 'pat@example.com', PASSWORD)
  assert.equal((await call({ url: '/api/me', cookies: joined.cookies })).status, 200)
  const linked = await withGoogle('pat@example.com', 'g-pat')
  pat = linked.cookies
  assert.equal(linked.location, '/')
  assert.equal((await call({ url: '/api/me', cookies: linked.cookies })).status, 200)
})

test('an invite for someone already on the team answers 409 and stays usable', async () => {
  const kept = await invite()
  const already = 'You\'re already on this team. Open OpenHut to carry on.'
  assert.deepEqual(errorOf(await join(kept, 'pat@example.com', NEW_PASSWORD, pat)), [409, already])
  assert.deepEqual(errorOf(await join(kept, 'inviter@example.com', PASSWORD)), [409, already])
  assert.equal((await call({ url: `/api/invites/${kept}` })).status, 200)
})

test('an invite with an email only works for that email', async () => {
  const link = await invite('ann@example.com')
  const refused = [400, 'This invite is for ann@example.com. Use that email, or ask for a new link.']
  assert.deepEqual(errorOf(await join(link, 'bob@example.com', PASSWORD)), refused)
  assert.deepEqual(errorOf(await join(link, 'ann@example.com', undefined, pat)), refused)
  assert.equal((await join(link, 'ann@example.com', PASSWORD)).status, 200)
})

test('removing someone ends their sessions, and their Google sign-in lands on the login page', async () => {
  await remove('pat@example.com')
  assert.equal((await call({ url: '/api/me', cookies: pat })).status, 401)
  assert.equal(await db.selectFrom('session').innerJoin('account', 'account.id', 'session.account_id').select('session.id').where('email', '=', 'pat@example.com').executeTakeFirst(), undefined)
  assert.equal((await withGoogle('pat@example.com', 'g-pat')).location, '/login?error=team')
})

test('a removed Google-only person rejoins from a new invite without a session, then Google signs them in', async () => {
  await addPeople({ id: 'usr_gonly001', email: 'gina@example.com', role: 'member' })
  assert.equal((await withGoogle('gina@example.com', 'g-gina')).location, '/')
  await remove('gina@example.com')
  const back = await join(await invite(), 'gina@example.com', NEW_PASSWORD)
  assert.deepEqual([back.status, back.cookies], [200, []])
  assert.equal((await signInWith('gina@example.com', NEW_PASSWORD)).status, 401)
  assert.equal((await withGoogle('gina@example.com', 'g-gina')).location, '/')
})

test('a removed person rejoins with a new password (no session) or their old one (signed in)', async () => {
  await join(await invite(), 'cara@example.com', PASSWORD)
  await remove('cara@example.com')
  const fresh = await join(await invite(), 'cara@example.com', NEW_PASSWORD)
  assert.deepEqual([fresh.status, fresh.cookies], [200, []])
  assert.equal((await signInWith('cara@example.com', PASSWORD)).status, 200)
  await remove('cara@example.com')
  const old = await join(await invite(), 'cara@example.com', PASSWORD)
  assert.equal((await call({ url: '/api/me', cookies: old.cookies })).status, 200)
})

test('a removed person’s email link lands on the login page, not a JSON error', async () => {
  mails.length = 0
  await remove('cara@example.com')
  await call({ url: '/api/auth/sign-in/magic-link', body: { email: 'cara@example.com', callbackURL: '/' } })
  const link = new URL(/https?:\/\/\S+/.exec(mails[0]?.text ?? '')![0])
  assert.equal((await call({ url: `${link.pathname}${link.search}` })).location, '/login?error=team')
})

test('Google linking an invited account that never proved its email drops the typed password and that account’s other sessions', async () => {
  const joined = await join(await invite(), 'dee@example.com', PASSWORD)
  assert.equal((await call({ url: '/api/me', cookies: joined.cookies })).status, 200)
  const linked = await withGoogle('dee@example.com', 'g-dee')
  assert.equal((await call({ url: '/api/me', cookies: linked.cookies })).status, 200)
  assert.equal((await call({ url: '/api/me', cookies: joined.cookies })).status, 401)
  assert.equal((await signInWith('dee@example.com', PASSWORD)).status, 401)
})
