import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { createHash, createHmac } from 'node:crypto'
import { createServer, request, type IncomingHttpHeaders } from 'node:http'
import type { AddressInfo } from 'node:net'
import { after, test } from 'node:test'
import { advance, bareOrg, person, useFakes } from './kit.ts'
import { buildApp, orgPath } from '../src/app.ts'
import { signIn } from '../src/auth.ts'
import { config, rules } from '../src/config.ts'
import { db } from '../src/db.ts'
import { machineOf } from '../src/machines.ts'
import { orgs } from '../src/orgs.ts'
import { isWebhook, queue, scopeCookie, signReceived, slackChallenge, wakeReason } from '../src/proxy.ts'

const fakes = useFakes()
const seen: { method: string; url: string; headers: IncomingHttpHeaders; body: string }[] = []
let answer = 200
const install = createServer((req, res) => {
  let body = ''
  req.on('data', (chunk) => { body += chunk })
  req.on('end', () => {
    seen.push({ method: req.method!, url: req.url!, headers: req.headers, body })
    res.writeHead(answer, { 'content-type': 'application/json' }).end('{"ok":true}')
  })
}).listen(0)
const installUrl = `http://127.0.0.1:${(install.address() as AddressInfo).port}`
const appDir = mkdtempSync(join(tmpdir(), 'cloud-app-'))
mkdirSync(join(appDir, 'assets'))
writeFileSync(join(appDir, 'index.html'), '<!doctype html><html><head><script src="/assets/app-1.js"></script></head></html>')
writeFileSync(join(appDir, 'assets', 'app-1.js'), 'app()')
config.appDir = appDir
const app = await buildApp()
await app.listen({ port: 0, host: '127.0.0.1' })
const port = (app.server.address() as AddressInfo).port
after(async () => { await app.close(); install.close() })

const cloudHost = new URL(config.url).host

function send({ host = cloudHost, method = 'GET', path = '/', headers = {}, body }: { host?: string; method?: string; path?: string; headers?: Record<string, string>; body?: string }) {
  return new Promise<{ status: number; headers: IncomingHttpHeaders; body: string }>((done, fail) => {
    const out = request({ host: '127.0.0.1', port, method, path, headers: { host, ...headers } }, (res) => {
      let text = ''
      res.on('data', (chunk) => { text += chunk })
      res.on('end', () => done({ status: res.statusCode!, headers: res.headers, body: text }))
    })
    out.on('error', fail)
    out.end(body)
  })
}

async function org(state: 'asleep' | 'awake') {
  const owner = await person()
  const box = (await fakes.boat.boat.create({ from: 'x', labels: {}, env: {}, key: randomUUID() })).id
  const id = await bareOrg({ owner: owner.id, state, box })
  await db.updateTable('machine').set({ url: installUrl }).where('org_id', '=', id).execute()
  const row = await db.selectFrom('org').selectAll().where('id', '=', id).executeTakeFirstOrThrow()
  return { id, owner, base: `/${row.slug}`, slug: row.slug, box }
}

test('only a member, an allowlisted webhook or a routine may wake a machine', () => {
  assert.equal(wakeReason({ method: 'POST', path: '/inbox/wh_1?x=1', member: false }), 'webhook')
  assert.equal(wakeReason({ method: 'POST', path: '/api/slack/events', member: false }), 'webhook')
  assert.equal(wakeReason({ method: 'GET', path: '/inbox/wh_1', member: false }), null)
  assert.equal(wakeReason({ method: 'POST', path: '/inbox/', member: false }), null)
  assert.equal(wakeReason({ method: 'GET', path: '/api/computers/link', member: false }), null)
  assert.equal(wakeReason({ method: 'GET', path: '/', member: true }), 'member')
  assert.equal(isWebhook({ method: 'POST', path: '/api/slack/events/x' }), false)
})

test('Slack url_verification is answered at the proxy', async () => {
  assert.equal(slackChallenge({ method: 'POST', path: '/api/slack/events', body: Buffer.from('{"type":"url_verification","challenge":"abc"}') }), 'abc')
  const { base } = await org('asleep')
  const reply = await send({ method: 'POST', path: `${base}/api/slack/events`, headers: { 'content-type': 'application/json' }, body: '{"type":"url_verification","challenge":"xyz"}' })
  assert.deepEqual([reply.status, JSON.parse(reply.body)], [200, { challenge: 'xyz' }])
})

test('anonymous requests and the relay link get 503 without waking a paused machine', async () => {
  const { id, base, box } = await org('asleep')
  const page = await send({ path: `${base}/`, headers: { accept: 'text/html' } })
  assert.equal(page.status, 503)
  assert.equal(page.headers['retry-after'], '5')
  assert.match(page.body, /is asleep/)
  const link = await send({ path: `${base}/api/computers/link` })
  assert.equal(link.status, 503)
  assert.equal(await (await machineOf(id))!.state, 'asleep')
  assert.ok(!fakes.boat.calls.includes(`resume ${box}`))
})

test('a signed-in member wakes it and gets the app at once, under its address, with its files', async () => {
  const { id, base, slug, owner } = await org('asleep')
  const token = await signIn({ email: owner.email, name: null, sub: null })
  const page = await send({ path: `${base}/agents/x`, headers: { accept: 'text/html', cookie: `oh_cloud=${token}` } })
  assert.equal(page.status, 200)
  assert.match(page.body, new RegExp(`<base href="/${slug}/">`))
  assert.match(page.body, new RegExp(`src="/${slug}/assets/app-1.js"`))
  assert.equal(await (await machineOf(id))!.state, 'waking')
  const asset = await send({ path: `${base}/assets/app-1.js`, headers: { cookie: `oh_cloud=${token}` } })
  assert.deepEqual([asset.status, asset.body], [200, 'app()'])
  assert.equal((await send({ path: `${base}/assets/..%2f..%2fetc%2fpasswd`, headers: { cookie: `oh_cloud=${token}` } })).body.includes('root:'), false)
})

test('while its computer wakes, a member’s API call is answered at once with the agents to show, and goes through once it’s awake', async () => {
  const { id, base, owner } = await org('asleep')
  const token = await signIn({ email: owner.email, name: null, sub: null })
  const waking = await send({ path: `${base}/api/me`, headers: { cookie: `oh_cloud=${token}` } })
  assert.deepEqual([waking.status, waking.headers['x-openhut-waking'], waking.headers['retry-after']], [503, 'waking', '2'])
  assert.deepEqual(JSON.parse(waking.body).waking, { state: 'waking', agents: [{ id: 'ag_eggchief', name: 'Chief of Staff', profile: 'egghead' }] })
  await db.updateTable('machine').set({ state: 'awake' }).where('org_id', '=', id).execute()
  const reply = await send({ path: `${base}/api/me`, headers: { cookie: `oh_cloud=${token}` } })
  assert.equal(reply.status, 200)
  assert.equal(seen.at(-1)!.url, '/api/me')
})

test('a member’s live socket wakes the computer and waits for it', async () => {
  const { id, base, owner } = await org('asleep')
  const token = await signIn({ email: owner.email, name: null, sub: null })
  const answer = await new Promise<number>((done) => {
    const out = request({ host: '127.0.0.1', port, path: `${base}/api/events`, headers: { host: cloudHost, cookie: `oh_cloud=${token}`, connection: 'Upgrade', upgrade: 'websocket' } })
    out.on('response', (res) => done(res.statusCode!))
    out.on('upgrade', (res) => done(res.statusCode!))
    out.on('error', () => done(0))
    out.end()
  })
  assert.equal(answer, 503)
  assert.equal(await (await machineOf(id))!.state, 'waking')
})

test('someone signed in but not a member does not wake it; a pushed member does', async () => {
  const { id, base } = await org('asleep')
  const stranger = await person()
  const token = await signIn({ email: stranger.email, name: null, sub: null })
  await send({ path: `${base}/`, headers: { cookie: `oh_cloud=${token}` } })
  assert.equal(await (await machineOf(id))!.state, 'asleep')
  await orgs.setMembers({ org: id, emails: [stranger.email.toUpperCase()] })
  await send({ path: `${base}/`, headers: { cookie: `oh_cloud=${token}` } })
  assert.equal(await (await machineOf(id))!.state, 'waking')
})

test('an awake machine gets the request with its prefix stripped, at its own Host, with the cloud host and prefix forwarded, the cloud cookie stripped and the machine secret added', async () => {
  const { base } = await org('awake')
  const reply = await send({ method: 'POST', path: `${base}/api/threads?x=1`, headers: { cookie: 'oh_cloud=secret; theirs=1', 'x-openhut-proxy': 'forged', 'x-openhut-received-at': 'forged', 'x-forwarded-host': 'evil.example', 'content-type': 'application/json' }, body: '{"a":1}' })
  assert.equal(reply.status, 200)
  const got = seen.at(-1)!
  assert.equal(got.url, '/api/threads?x=1')
  assert.equal(got.headers.host, new URL(installUrl).host)
  assert.equal(got.headers['x-forwarded-host'], cloudHost)
  assert.equal(got.headers['x-forwarded-prefix'], base)
  assert.equal(got.headers['x-forwarded-proto'], 'http')
  assert.equal(got.headers.cookie, 'theirs=1')
  assert.equal(got.headers['x-openhut-proxy'], 'machine-secret')
  assert.equal(got.headers['x-openhut-received-at'], undefined)
  assert.equal(got.body, '{"a":1}')
})

test('webhooks to a paused machine are queued, wake it and are delivered once it answers, signed', async () => {
  const { id, base } = await org('asleep')
  const reply = await send({ method: 'POST', path: `${base}/inbox/wh_9`, headers: { 'content-type': 'application/json', cookie: 'oh_cloud=x' }, body: '{"n":1}' })
  assert.equal(reply.status, 202)
  assert.equal(await (await machineOf(id))!.state, 'waking')
  assert.equal(await queue.pending(id), 1)
  assert.equal(await queue.deliver(id), 0)
  await db.updateTable('machine').set({ state: 'awake' }).where('org_id', '=', id).execute()
  assert.equal(await queue.deliver(id), 1)
  const got = seen.at(-1)!
  assert.equal(got.url, '/inbox/wh_9')
  assert.equal(got.body, '{"n":1}')
  assert.equal(got.headers.cookie, undefined)
  assert.equal(got.headers['x-forwarded-host'], cloudHost)
  assert.equal(got.headers['x-forwarded-prefix'], base)
  const hook = await db.selectFrom('webhook').selectAll().where('org_id', '=', id).executeTakeFirstOrThrow()
  assert.equal(got.headers['x-openhut-received-at'], signReceived({ secret: 'machine-secret', at: hook.received_at, slackSignature: hook.headers['x-slack-signature'] ?? '' }))
  assert.equal(await queue.pending(id), 0)
})

test('the queue retries failures in order and dead-letters a refused webhook', async () => {
  const { id } = await org('awake')
  await queue.add({ org: id, method: 'POST', path: '/inbox/a', headers: {}, body: Buffer.from('1') })
  await queue.add({ org: id, method: 'POST', path: '/inbox/b', headers: {}, body: Buffer.from('2') })
  answer = 503
  assert.equal(await queue.deliver(id), 0)
  assert.equal(seen.at(-1)!.url, '/inbox/a')
  assert.equal(await queue.deliver(id), 0)
  advance(31_000)
  answer = 200
  assert.equal(await queue.deliver(id), 2)
  assert.deepEqual(seen.slice(-2).map((each) => each.url), ['/inbox/a', '/inbox/b'])
  await queue.add({ org: id, method: 'POST', path: '/inbox/bad', headers: {}, body: Buffer.from('3') })
  answer = 404
  await queue.deliver(id)
  answer = 200
  assert.deepEqual((await queue.deadLetters(id)).map((each) => each.path), ['/inbox/bad'])
  assert.match(fakes.alerts.at(-1)!, /dead-letter/)
})

test('at $0 the address shows Out of credits and nothing wakes', async () => {
  const { id, base, owner } = await org('asleep')
  await db.insertInto('ledger').values({ person_id: owner.id, org_id: id, kind: 'ai', micros: 6_000_000, note: null, by: 'sync', idem: null }).execute()
  const token = await signIn({ email: owner.email, name: null, sub: null })
  const page = await send({ path: `${base}/`, headers: { accept: 'text/html', cookie: `oh_cloud=${token}` } })
  assert.equal(page.status, 402)
  assert.match(page.body, /Out of credits/)
  assert.equal(await (await machineOf(id))!.state, 'asleep')
})

test('the install pushes its members and team name with its admin token', async () => {
  const { id, base } = await org('awake')
  await db.updateTable('org').set({ admin_token_hash: (await import('../src/secrets.ts')).sha256('tok') }).where('id', '=', id).execute()
  const refused = await send({ method: 'PUT', path: '/api/installs/members', headers: { 'content-type': 'application/json', authorization: 'Bearer nope' }, body: '{"members":[]}' })
  assert.equal(refused.status, 401)
  const ok = await send({ method: 'PUT', path: '/api/installs/members', headers: { 'content-type': 'application/json', authorization: 'Bearer tok' }, body: JSON.stringify({ address: `${config.url}${base}`, name: ' Renamed Team ', members: [{ email: 'A@x.com', role: 'owner' }, { email: 'b@x.com', role: 'member' }] }) })
  assert.equal(ok.status, 200)
  assert.equal(await orgs.isMember({ org: id, email: 'a@X.com' }), true)
  assert.equal(await orgs.isMember({ org: id, email: 'b@x.com' }), true)
  assert.equal((await db.selectFrom('org').select('name').where('id', '=', id).executeTakeFirstOrThrow()).name, 'Renamed Team')
  const unnamed = await send({ method: 'PUT', path: '/api/installs/members', headers: { 'content-type': 'application/json', authorization: 'Bearer tok' }, body: JSON.stringify({ name: null, members: [] }) })
  assert.equal(unnamed.status, 200)
  assert.equal((await db.selectFrom('org').select('name').where('id', '=', id).executeTakeFirstOrThrow()).name, 'Renamed Team')
  const old = await send({ method: 'PUT', path: '/api/installs/members', headers: { 'content-type': 'application/json', authorization: 'Bearer tok' }, body: '{"emails":["a@x.com"]}' })
  assert.equal(old.status, 400)
})

test('an install signs people in through the control plane with an authorization code', async () => {
  const { id, base, owner } = await org('awake')
  await db.updateTable('org').set({ admin_token_hash: (await import('../src/secrets.ts')).sha256('admin-tok') }).where('id', '=', id).execute()
  const client = `${config.url}${base}`
  const query = new URLSearchParams({ client_id: client, redirect_uri: `${client}/api/auth/callback`, response_type: 'code', state: 'st', nonce: 'nn' })
  const anonymous = await send({ path: `/oauth/authorize?${query}` })
  assert.match(anonymous.headers.location!, /^\/sign-in\?to=/)
  const token = await signIn({ email: owner.email, name: 'Sam', sub: null })
  const authorized = await send({ path: `/oauth/authorize?${query}`, headers: { cookie: `oh_cloud=${token}` } })
  const back = new URL(authorized.headers.location!)
  assert.equal(`${back.origin}${back.pathname}`, `${client}/api/auth/callback`)
  assert.equal(back.searchParams.get('state'), 'st')
  const form = (secret: string) => new URLSearchParams({ grant_type: 'authorization_code', code: back.searchParams.get('code')!, redirect_uri: `${client}/api/auth/callback`, client_id: client, client_secret: secret }).toString()
  const wrong = await send({ method: 'POST', path: '/oauth/token', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form('nope') })
  assert.equal(wrong.status, 400)
  const authorizedAgain = await send({ path: `/oauth/authorize?${query}`, headers: { cookie: `oh_cloud=${token}` } })
  const code = new URL(authorizedAgain.headers.location!).searchParams.get('code')!
  const ok = await send({ method: 'POST', path: '/oauth/token', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: `${client}/api/auth/callback`, client_id: client, client_secret: 'admin-tok' }).toString() })
  assert.equal(ok.status, 200)
  const claims = JSON.parse(Buffer.from(JSON.parse(ok.body).id_token.split('.')[1], 'base64url').toString())
  assert.deepEqual([claims.aud, claims.email, claims.nonce, claims.sub], [client, owner.email, 'nn', owner.id])
  const sibling = await org('awake')
  const otherOrg = await send({ path: `/oauth/authorize?${new URLSearchParams({ client_id: client, redirect_uri: `${config.url}${sibling.base}/api/auth/callback`, response_type: 'code' })}`, headers: { cookie: `oh_cloud=${token}` } })
  assert.equal(otherOrg.status, 400)
  const slash = await send({ path: `/oauth/authorize?${new URLSearchParams({ client_id: `${client}/`, redirect_uri: `${client}/api/auth/callback`, response_type: 'code' })}`, headers: { cookie: `oh_cloud=${token}` } })
  assert.equal(slash.status, 400)
  const verifier = 'v'.repeat(43)
  const pkce = new URLSearchParams({ client_id: client, redirect_uri: `${client}/api/oidc-sign-in/callback`, response_type: 'code', nonce: 'n2', code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' })
  const pkceCode = new URL((await send({ path: `/oauth/authorize?${pkce}`, headers: { cookie: `oh_cloud=${token}` } })).headers.location!).searchParams.get('code')!
  const byVerifier = await send({ method: 'POST', path: '/oauth/token', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code: pkceCode, redirect_uri: `${client}/api/oidc-sign-in/callback`, client_id: client, code_verifier: verifier }).toString() })
  assert.equal(byVerifier.status, 200)
  assert.equal(JSON.parse(Buffer.from(JSON.parse(byVerifier.body).id_token.split('.')[1], 'base64url').toString()).aud, `${config.url}${base}`)
  const evil = await send({ path: `/oauth/authorize?${new URLSearchParams({ client_id: client, redirect_uri: 'https://evil.com/cb', response_type: 'code' })}`, headers: { cookie: `oh_cloud=${token}` } })
  assert.equal(evil.status, 400)
})

test('forms on the control plane only accept posts from its own page', async () => {
  const owner = await person()
  const token = await signIn({ email: owner.email, name: null, sub: null })
  const body = 'slug=csrf-test&name=x'
  const forged = await send({ method: 'POST', path: '/orgs', headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: `oh_cloud=${token}`, origin: 'http://evil.example' }, body })
  assert.equal(forged.status, 403)
  const real = await send({ method: 'POST', path: '/orgs', headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: `oh_cloud=${token}`, origin: config.url }, body })
  assert.equal(real.status, 302)
})

test('the app reads the account and creates organizations from the same origin; links are path addresses', async () => {
  const { base, owner } = await org('awake')
  const token = await signIn({ email: owner.email, name: null, sub: null })
  const me = await send({ path: '/api/me', headers: { cookie: `oh_cloud=${token}` } })
  const account = JSON.parse(me.body)
  assert.deepEqual([account.balance, account.owned, account.ownLimit, account.organizations[0].url, account.organizations[0].website], [5, 1, 3, `${config.url}${base}`, null])
  const json = { 'content-type': 'application/json', cookie: `oh_cloud=${token}` }
  const stranger = await send({ method: 'POST', path: '/api/organizations', headers: { ...json, origin: 'http://evil.example' }, body: '{"name":"Side project"}' })
  assert.equal(stranger.status, 403)
  const made = await send({ method: 'POST', path: '/api/organizations', headers: { ...json, origin: config.url }, body: '{"name":"Side Project!"}' })
  assert.equal(made.status, 201)
  assert.equal(JSON.parse(made.body).url, `${config.url}/side-project`)
  const again = await send({ method: 'POST', path: '/api/organizations', headers: { ...json, origin: config.url }, body: '{"name":"Side project"}' })
  assert.equal(JSON.parse(again.body).url, `${config.url}/side-project-2`)
  const full = await send({ method: 'POST', path: '/api/organizations', headers: { ...json, origin: config.url }, body: '{"name":"Fourth"}' })
  assert.deepEqual([full.status, JSON.parse(full.body).error.message], [409, 'You can own 3 organizations. Delete one to make another.'])
  const signedOut = await send({ path: '/api/me' })
  assert.equal(signedOut.status, 401)
})

test('the first path segment picks the organization; everything else is the control plane', async () => {
  assert.deepEqual(orgPath('/acme'), { slug: 'acme', rest: '/' })
  assert.deepEqual(orgPath('/acme?x=1'), { slug: 'acme', rest: '/?x=1' })
  assert.deepEqual(orgPath('/acme/inbox/wh_1?x=1'), { slug: 'acme', rest: '/inbox/wh_1?x=1' })
  assert.equal(orgPath('/api/me'), null)
  assert.equal(orgPath('/'), null)
  const { base } = await org('awake')
  const bare = await send({ path: `${base}?x=1` })
  assert.deepEqual([bare.status, bare.headers.location], [308, `${base}/?x=1`])
  await send({ path: `${base}/` })
  assert.equal(seen.at(-1)!.url, '/')
  const health = await send({ path: '/api/health' })
  assert.equal(JSON.parse(health.body).object, 'health')
  const unknown = await send({ path: '/no-such-org/x' })
  assert.equal(unknown.status, 404)
})

test('every control-plane route’s first segment is reserved, so no organization can take it', async () => {
  const firsts = new Set([...app.printRoutes({ commonPrefix: false }).matchAll(/^ {4}[├└]── ([^\s/(]+)/gm)].map((match) => match[1]!))
  assert.ok(firsts.has('api') && firsts.has('oauth') && firsts.has('.well-known') && firsts.has('billing'), [...firsts].join(','))
  for (const first of firsts) assert.ok(rules.reserved.includes(first), `${first} is a control-plane route but not reserved`)
})

test('a machine’s cookies are kept under its own path and can’t set the cloud cookie', () => {
  assert.equal(scopeCookie({ cookie: 'sid=1; Path=/; HttpOnly; Domain=cloud.openhut.dev', slug: 'acme' }), 'sid=1; Path=/acme/; HttpOnly')
  assert.equal(scopeCookie({ cookie: 'sid=1', slug: 'acme' }), 'sid=1; Path=/acme/')
  assert.equal(scopeCookie({ cookie: 'sid=1; path=/acme/api', slug: 'acme' }), 'sid=1; Path=/acme/api')
  assert.equal(scopeCookie({ cookie: 'sid=1; Path=/acmeco/', slug: 'acme' }), 'sid=1; Path=/acme/')
  assert.equal(scopeCookie({ cookie: 'oh_cloud=stolen; Path=/', slug: 'acme' }), null)
  assert.equal(scopeCookie({ cookie: 'openhut_session_acme=ohs_1; HttpOnly; SameSite=Strict; Path=/acme/; Max-Age=2592000; Secure', slug: 'acme' }), 'openhut_session_acme=ohs_1; Path=/acme/; HttpOnly; SameSite=Strict; Max-Age=2592000; Secure')
  assert.equal(scopeCookie({ cookie: 'openhut_google_state_acme=s; HttpOnly; SameSite=Lax; Path=/acme/api/google-sign-in; Max-Age=600; Secure', slug: 'acme' }), 'openhut_google_state_acme=s; Path=/acme/api/google-sign-in; HttpOnly; SameSite=Lax; Max-Age=600; Secure')
})

test('received-at signature matches what the install checks (relayedAt in openhut inbound.ts)', () => {
  const key = createHash('sha256').update('machine-secret').digest('hex')
  const header = signReceived({ secret: 'machine-secret', at: new Date(1_700_000_000_500), slackSignature: 'v0=abc' })
  assert.equal(header, `t=1700000000,v1=${createHmac('sha256', key).update('1700000000:v0=abc').digest('hex')}`)
})
