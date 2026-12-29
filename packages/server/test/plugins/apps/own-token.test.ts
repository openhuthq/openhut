import { test } from 'node:test'
import assert from 'node:assert/strict'
import Fastify from 'fastify'
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { answerErrors } from '../../../src/server/platform/http-error.ts'
import { sha, unseal } from '../../../src/server/platform/secrets.ts'
import { addPeople } from '../../server/people.ts'
import { appsController } from '../../../src/plugins/apps/index.ts'

const zone = { id: 'a'.repeat(32), name: 'example.com', status: 'active', account: { id: 'b'.repeat(32), name: 'Acme' } }
const token = 'cfat_' + 'k'.repeat(48)

test('a self-hosted team connects Cloudflare with its own token, with no OAuth client', async (t) => {
  await migrate()
  await addPeople([
    { id: 'usr_maya', email: 'maya@example.com', role: 'admin' },
    { id: 'usr_sam', email: 'sam@example.com', role: 'member' },
  ])
  for (const who of ['maya', 'sam']) {
    await db.insertInto('session').values({ id: 'ses_' + who, token_hash: sha('tok-' + who), account_id: 'acc_usr_' + who, expires_at: new Date(Date.now() + 60000) }).execute()
  }
  const server = Fastify()
  answerErrors(server)
  server.setValidatorCompiler(validatorCompiler)
  server.setSerializerCompiler(serializerCompiler)
  await server.register(appsController, { prefix: '/api/team-apps' })
  const original = globalThis.fetch
  const design: unknown[] = []
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith('/access/certs')) return Response.json({ keys: [{}] })
    if (url.hostname !== 'api.cloudflare.com') return new Response('', { status: 404 })
    const path = url.pathname.replace('/client/v4', '').replace('/accounts/' + zone.account.id, '')
    if (new Headers(init?.headers).get('authorization') !== 'Bearer ' + token) return Response.json({ success: false, errors: [{ code: 1000 }] }, { status: 401 })
    const api = (result: unknown) => Response.json({ success: true, result })
    if (path === '/zones') return api([zone])
    if (path === '/zones/' + zone.id) return api(zone)
    if (path === '/access/organizations') {
      if (init?.method === 'PATCH') design.push(JSON.parse(String(init.body)))
      return api({ auth_domain: 'acme.cloudflareaccess.com' })
    }
    return api([])
  }
  t.after(async () => {
    globalThis.fetch = original
    await server.close()
  })
  const call = (path: string, payload?: object, who = 'maya') =>
    server.inject({ url: '/api/team-apps' + path, method: payload ? 'POST' : 'GET', headers: { cookie: 'openhut_session=tok-' + who }, payload })

  const page = new URL((await call('/')).json().tokenPage)
  assert.equal(page.hostname, 'dash.cloudflare.com')
  assert.equal(JSON.parse(page.searchParams.get('permissionGroupKeys')!).length, 8)
  assert.equal((await call('/', undefined, 'sam')).json().tokenPage, undefined)

  assert.equal((await call('/token', { token }, 'sam')).statusCode, 403)
  const half = await call('/token', { token: 'cfat_short' })
  assert.deepEqual([half.statusCode, half.json().error.message], [400, 'Paste the whole token from Cloudflare.'])
  const wrong = await call('/token', { token: token.replace('k', 'x') })
  assert.deepEqual([wrong.statusCode, wrong.json().error.message], [400, 'Cloudflare didn’t accept this token. Copy it again, or create a new one.'])

  const { ticket } = (await call('/token', { token: ` ${token}\n` })).json()
  const [found] = (await call('/zones', { ticket })).json()
  assert.deepEqual([found.name, found.signIn.design], ['example.com', true])
  const connected = await call('/connect', { ticket, zone: zone.id, signIn: false })
  assert.equal(connected.json().base, 'internal.example.com')
  const { config } = await db.selectFrom('app_hosting').select('config').executeTakeFirstOrThrow()
  assert.equal(config.includes(token), false)
  assert.equal(JSON.parse(unseal(config)).token, token)

  assert.deepEqual((await call('/git')).json(), { reconnect: true })
  assert.deepEqual((await call('/authorize', { id: '', signIn: true })).json(), { left: null })
  assert.equal(design.length, 1)
})
