import { test } from 'node:test'
import assert from 'node:assert/strict'
import Fastify from 'fastify'
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { answerErrors } from '../../../src/server/platform/http-error.ts'
import { publicAddress } from '../../../src/server/platform/address.ts'
import { sha } from '../../../src/server/platform/secrets.ts'
import { phoneController, phoneSignInController } from '../../../src/server/team/phone-sign-in-controller.ts'
import { deviceOf } from '../../../src/server/team/phone-sign-in-service.ts'
import { meController } from '../../../src/server/team/team-controller.ts'

await migrate()
const app = Fastify()
answerErrors(app)
app.setValidatorCompiler(validatorCompiler)
app.setSerializerCompiler(serializerCompiler)
await app.register(meController, { prefix: '/api/me' })
await app.register(phoneSignInController, { prefix: '/api/phone-codes' })
await app.register(phoneController, { prefix: '/api/sessions' })
await app.ready()
test.after(() => app.close())

const OWNER = { authorization: 'Bearer test-key' }
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 OpenHutPhone'
const code = async () => (await app.inject({ method: 'POST', url: '/api/phone-codes', headers: OWNER })).json<{ url: string; expiresAt: string; expiresIn: number }>()
const tokenOf = ({ url }: { url: string }) => url.split('/').at(-1) ?? ''
const redeem = (token: string) => app.inject({ method: 'GET', url: `/api/phone-codes/${token}`, headers: { 'user-agent': IPHONE } })

test('a code signs a phone in once and lands on the app; the code is the public address plus a token, and only its hash is kept', async () => {
  const { url, expiresAt, expiresIn } = await code()
  assert.equal(expiresIn, 300)
  const token = url.split('/').at(-1) ?? ''
  assert.ok(url.startsWith(`${publicAddress()}/api/phone-codes/ohp_`))
  assert.ok(Date.parse(expiresAt) - Date.now() <= 5 * 60_000)
  assert.equal(await db.selectFrom('code').select('id').where('token_hash', '=', token).executeTakeFirst(), undefined)
  const first = await redeem(token)
  assert.deepEqual([first.statusCode, first.headers.location], [302, '/'])
  const cookie = String(first.headers['set-cookie']).split(';')[0]
  assert.match(cookie, /^openhut\.session_token=/)
  assert.equal((await app.inject({ url: '/api/me', headers: { cookie } })).statusCode, 200)
  const again = await redeem(token)
  assert.deepEqual([again.statusCode, again.headers.location, again.headers['set-cookie']], [302, '/login?error=phone', undefined])
  assert.equal((await app.inject({ url: '/api/me', headers: { cookie } })).statusCode, 200)
})

test('an expired code, a made-up code and a used code replaced by a newer one all fail', async () => {
  const old = await code()
  await redeem(tokenOf(old))
  const expired = await code()
  await db.updateTable('code').set({ expires_at: new Date(Date.now() - 1000) }).where('token_hash', '=', sha(tokenOf(expired))).execute()
  assert.equal((await redeem(tokenOf(expired))).headers.location, '/login?error=phone')
  assert.equal((await redeem(tokenOf(old))).headers.location, '/login?error=phone')
  assert.equal((await redeem('ohp_made_up')).headers.location, '/login?error=phone')
})

test('signed-in phones are listed with their device, and signing one out ends its session', async () => {
  const signedIn = await redeem(tokenOf(await code()))
  const cookie = String(signedIn.headers['set-cookie']).split(';')[0]
  const phones = (await app.inject({ url: '/api/sessions', headers: OWNER })).json<{ data: { id: string; device: string }[] }>().data
  assert.ok(phones.length >= 2)
  assert.equal(phones[0]?.device, 'iPhone')
  assert.deepEqual(['OpenHut/12 CFNetwork/3860.100.1 Darwin/25.0.0', 'okhttp/4.12.0', undefined].map(deviceOf), ['iPhone', 'Android phone', 'Phone'])
  const removed = await app.inject({ method: 'DELETE', url: `/api/sessions/${phones[0]?.id}`, headers: OWNER })
  assert.equal(removed.statusCode, 200)
  assert.equal((await app.inject({ url: '/api/me', headers: { cookie } })).statusCode, 401)
  assert.equal((await app.inject({ method: 'DELETE', url: `/api/sessions/${phones[0]?.id}`, headers: OWNER })).statusCode, 404)
})

test('an admin review code lasts the days asked for and signs in again and again, and a normal code leaves it alone', async () => {
  const made = await app.inject({ method: 'POST', url: '/api/phone-codes', headers: OWNER, payload: { days: 30 } })
  const review = made.json<{ url: string; expiresIn: number }>()
  assert.equal(review.expiresIn, 30 * 86_400)
  await code()
  for (let i = 0; i < 2; i++) assert.deepEqual([(await redeem(tokenOf(review))).headers.location], ['/'])
  const next = (await app.inject({ method: 'POST', url: '/api/phone-codes', headers: OWNER, payload: { days: 30 } })).json<{ url: string }>()
  assert.equal((await redeem(tokenOf(review))).headers.location, '/login?error=phone')
  assert.equal((await redeem(tokenOf(next))).headers.location, '/')
  assert.equal((await app.inject({ method: 'POST', url: '/api/phone-codes', headers: OWNER, payload: { days: 91 } })).statusCode, 400)
})

test('too many tries end on the sign-in page, never on an error body', async () => {
  for (let i = 0; i < 31; i++) await redeem('ohp_made_up')
  const limited = await redeem('ohp_made_up')
  assert.deepEqual([limited.statusCode, limited.headers.location], [302, '/login?error=phone'])
})

test('making a code needs a signed-in person', async () => {
  assert.equal((await app.inject({ method: 'POST', url: '/api/phone-codes' })).statusCode, 401)
})
