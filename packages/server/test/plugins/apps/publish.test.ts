import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'
import Fastify from 'fastify'
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { answerErrors } from '../../../src/server/platform/http-error.ts'
import { seal, sha, unseal } from '../../../src/server/platform/secrets.ts'
import { asks } from '../../../src/core/asks.ts'
import { addPeople } from '../../server/people.ts'
import { botTools } from '../../helpers/bot-tools.ts'
import { botApps, iconOf, refreshViewers, resumePublish } from '../../../src/plugins/apps/apps.ts'
import { orgScope } from '../../../src/server/platform/org-scope.ts'
import { settings } from '../../../src/server/platform/settings.ts'
import { appsController } from '../../../src/plugins/apps/index.ts'

test('bot draft → admin OAuth → domain → publish → update → revoke (simulated Cloudflare)', async (t) => {
  await migrate()
  await addPeople([
    { id: 'usr_maya', email: 'maya@example.com', role: 'admin' },
    { id: 'usr_sam', email: 'sam@example.com', role: 'member' },
  ])
  await db
    .insertInto('agent')
    .values({
      id: 'ag_ops',
      name: 'Ops',
      owner_id: 'usr_maya',
      shared: false,
      instructions: '#',
      model: 'sonnet',
      net: 120,
      channel_key: seal('k'.repeat(48)),
    })
    .execute()
  for (const who of ['maya', 'sam'])
    await db
      .insertInto('session')
      .values({ id: 'ses_' + who, token_hash: sha('tok-' + who), account_id: 'acc_usr_' + who, expires_at: new Date(Date.now() + 60000) })
      .execute()
  const server = Fastify()
  answerErrors(server)
  server.setValidatorCompiler(validatorCompiler)
  server.setSerializerCompiler(serializerCompiler)
  await server.register(appsController, { prefix: '/api/team-apps' })
  let allowed = ['maya@example.com']
  let denyDns = false
  const original = globalThis.fetch
  const old = process.env.OPENHUT_CLOUDFLARE_CLIENT_ID
  process.env.OPENHUT_CLOUDFLARE_CLIENT_ID = 'test'
  t.after(async () => {
    globalThis.fetch = original
    if (old) process.env.OPENHUT_CLOUDFLARE_CLIENT_ID = old
    else delete process.env.OPENHUT_CLOUDFLARE_CLIENT_ID
    await server.close()
  })
  const tools = await botTools('ag_ops')
  const make = async (args: Record<string, unknown>) => {
    const r = await tools.callTool({ name: 'publish_artifact', arguments: { title: 'Expenses\u202e', ...args } })
    assert.ok(!r.isError, r.content[0].text)
    return r.content[0].text.match(/art_[a-z0-9]+/)![0]
  }
  const artifact = await make({ files: [{ path: 'index.html', text: '<h1>Expenses</h1>' }] })
  const submit = async (ver: number) => {
    const result = await tools.callTool({ name: 'request_publish', arguments: { artifact, ver } })
    assert.ok(!result.isError, result.content[0].text)
    assert.ok(result.content[0].text.includes('/bots/ag_ops/a/' + artifact))
    assert.equal(result.content[0].text.split('://').length, 2)
    return (await db.selectFrom('team_app').select('id').where('artifact', '=', artifact).executeTakeFirstOrThrow()).id
  }
  const id = await submit(1)
  const call = (path: string, payload?: object, who = 'maya') =>
    server.inject({
      url: '/api/team-apps' + path,
      method: payload ? 'POST' : 'GET',
      headers: { cookie: 'openhut_session=tok-' + who },
      payload,
    })
  assert.equal((await call('/' + id, undefined, 'sam')).statusCode, 403)
  assert.equal((await call('/')).json().apps[0].bot, 'ag_ops')
  assert.equal((await call('/' + id)).json().artifact, artifact)
  const shared = async () => (await call('/', undefined, 'sam')).json()
  assert.deepEqual(await shared(), { base: null, apps: [] })
  let gitAllowed = false
  globalThis.fetch = async (input) => Response.redirect('https://app.example/callback?' + (gitAllowed && !/access-(org|idp)\.write/.test(String(input)) ? 'login' : 'error=invalid_scope'))
  const early = new URL((await call('/authorize', { id })).json().url)
  assert.doesNotMatch(early.searchParams.get('scope')!, /artifacts/)
  gitAllowed = true
  const start = await call('/authorize', { id })
  assert.equal(start.statusCode, 200, start.body)
  let auth = new URL(start.json().url)
  assert.equal(auth.searchParams.get('code_challenge_method'), 'S256')
  for (const scope of ['workers-scripts.admin', 'artifacts.write', 'artifacts.read']) assert.ok(auth.searchParams.get('scope')?.split(' ').includes(scope))
  assert.doesNotMatch(auth.searchParams.get('scope')!, /access-(org|idp)\.write/)
  const callback = '/callback?state=' + auth.searchParams.get('state') + '&code=abc'
  let worker = '',
    host = '',
    databases = 0,
    protectedHost = false,
    denySignIn = '',
    phases: (string | undefined)[] = [],
    phase = async (): Promise<string | undefined> => undefined,
    denyUpload = false,
    icon = 200,
    refreshes = 0,
    registered = false
  let design: Record<string, string> = {}
  let orgName = 'acme.cloudflareaccess.com'
  let providers: { type: string; name: string; config?: object }[] = []
  const wiki = { id: 'other', type: 'self_hosted', domain: 'wiki.example.com' }
  let accessApps: object[] = [wiki]
  const signInChanges: object[] = []
  const signInScopes = 'access-org.write access-idp.write'
  const granted = new Map<string, string>()
  const zone = { id: 'b'.repeat(32), status: 'active', name: 'example.com', account: { id: 'a'.repeat(32), name: 'Acme' } }
  const issuer = 'https://acme.cloudflareaccess.com'
  const uploads: string[] = []
  const renewed: string[][] = []
  const api = (result: unknown) => Response.json({ success: true, result })
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input))
    if (url.pathname === '/oauth2/auth') return Response.redirect('https://app.example/callback?' + (registered ? 'login' : 'error=invalid_scope'))
    if (url.hostname === 'dash.cloudflare.com') {
      if ((init?.body as URLSearchParams).get('grant_type') === 'refresh_token') {
        refreshes++
        return Response.json({ access_token: 'confidential-test-value' })
      }
      assert.equal(
        sha((init?.body as URLSearchParams).get('code_verifier')!),
        Buffer.from(auth.searchParams.get('code_challenge')!, 'base64url').toString('hex'),
      )
      const scope = auth.searchParams.get('scope')!
      const token = scope === signInScopes ? 'sign-in-test-value' : 'confidential-test-value'
      granted.set('Bearer ' + token, scope)
      return Response.json({ access_token: token, refresh_token: 'refresh' })
    }
    if (url.hostname === 't3.gstatic.com') return new Response('png', { status: icon })
    if (url.origin === issuer) return Response.json({ keys: [{}] })
    if (host && url.hostname === host)
      return protectedHost ? Response.redirect(issuer + '/cdn-cgi/access/login/' + host) : new Response('unprotected')
    assert.equal(url.hostname, 'api.cloudflare.com')
    const path = url.pathname.replace(/^\/client\/v4(\/accounts\/[a-z0-9]+)?/, '')
    const accountWide = ['/access/organizations', '/access/identity_providers'].includes(path) && init?.method !== 'GET'
    const bearer = new Headers(init?.headers).get('authorization')!
    if (accountWide) assert.ok(granted.get(bearer)?.endsWith(signInScopes))
    else assert.equal(bearer, 'Bearer confidential-test-value')
    if (path === '/zones') return api([zone])
    if (path.endsWith('/dns_records')) return denyDns
      ? Response.json({ success: false, errors: [{ code: 10000, message: 'confidential-test-value' }] }, { status: 403 })
      : api([])
    if (path.startsWith('/zones/')) return api(zone)
    if (accountWide) {
      if (denySignIn.includes(path)) return Response.json({ success: false, errors: [{ code: 10000 }] }, { status: 403 })
      signInChanges.push({ method: init?.method, ...JSON.parse(String(init?.body)) })
      return api({})
    }
    if (path === '/access/organizations') return api({ name: orgName, auth_domain: 'acme.cloudflareaccess.com', login_design: design })
    if (path === '/access/identity_providers') return api(providers)
    if (path.startsWith('/access/apps')) {
      const page = Number(url.searchParams.get('page'))
      if (page) return api(accessApps.slice(page - 1, page))
      if (init?.method === 'GET') return api(path === '/access/apps' ? accessApps : { name: worker, domain: host })
      const body = JSON.parse(String(init?.body))
      assert.equal(body.name, 'Expenses')
      assert.match(body.policies[0].name, /^oh-app-/)
      assert.deepEqual(body.policies[0].include, allowed.map(email => ({ email: { email } })))
      return api({ id: 'access', aud: 'aud' })
    }
    if (path === '/d1/database') return api(init?.method === 'POST' ? { uuid: 'db-' + ++databases } : [])
    if (/^\/d1\/database\/db-\d\/query$/.test(path)) {
      const query = JSON.parse(String(init?.body))
      if (query.sql.includes('INSERT OR REPLACE INTO grants')) renewed.push(JSON.parse(query.params[1]))
      return api([{ success: true }])
    }
    if (path.endsWith('/subdomain')) return api({ enabled: false, previews_enabled: false })
    if (path.startsWith('/workers/scripts/')) {
      if (denyUpload) return Response.json({ success: false, errors: [{ code: 10013 }] }, { status: 500 })
      const form = init?.body as FormData
      uploads.push(await (form.get('index.js') as Blob).text())
      phases.push(await phase())
      return api({})
    }
    if (path === '/workers/domains') {
      if (init?.method === 'GET') return api([])
      const body = JSON.parse(String(init?.body))
      host = body.hostname
      worker = body.service
      return api({ id: 'domain' })
    }
    if (path.startsWith('/artifacts/')) return Response.json({ success: false, errors: [{ code: 10003 }] }, { status: 403 })
    if (path === '/workers/domains/domain') return api({ hostname: host, service: worker })
    throw Error('Unexpected path ' + path)
  }
  const returned = await call(callback)
  assert.equal(returned.statusCode, 302, returned.body)
  const ticket = new URL(returned.headers.location!, 'https://app.example').searchParams.get('ticket')
  assert.equal((await call(callback)).statusCode, 409)
  assert.equal((await call('/zones', { ticket })).json()[0].name, zone.name)
  const offer = async () => (await call('/zones', { ticket })).json()[0].signIn
  const launcher = { id: 'launcher', type: 'app_launcher' }
  accessApps = [launcher]
  assert.equal(await offer(), null)
  registered = true
  await settings.setTeamName('Acme')
  assert.deepEqual(await offer(), { design: true, codes: true, others: false })
  accessApps = [launcher, wiki]
  assert.deepEqual(await offer(), { design: true, codes: false, others: true })
  design = { header_text: 'Welcome' }
  assert.equal(await offer(), null)
  accessApps = [launcher]
  assert.deepEqual(await offer(), { design: false, codes: true, others: false })
  providers = [{ type: 'onetimepin', name: '' }]
  assert.equal(await offer(), null)
  design = {}
  providers = []
  const connected = await call('/connect', { ticket, zone: zone.id })
  assert.equal(connected.statusCode, 200, connected.body)
  assert.deepEqual(connected.json(), { base: 'internal.example.com', left: null })
  assert.equal((await call('/connect', { ticket, zone: zone.id })).statusCode, 409)
  assert.ok(!(await db.selectFrom('app_hosting').select('config').executeTakeFirstOrThrow()).config.includes('confidential-test-value'))
  const read = async () => {
    const r = await call('/' + id)
    assert.equal(r.statusCode, 200, r.body)
    assert.ok(!r.body.includes('confidential-test-value'))
    const { host, release } = r.json()
    return { host, release, viewers: ['maya@example.com'] }
  }
  const lookup = async () => {
    const result = await tools.callTool({ name: 'list_team_apps', arguments: {} })
    assert.ok(!result.isError, result.content[0].text)
    return JSON.parse(result.content[0].text)
  }
  assert.deepEqual(await lookup(), [{ id, title: 'Expenses', draftVersion: 1, liveVersion: null, url: null }])
  phase = async () => (await call('/')).json().apps.find((item: { id: string }) => item.id === id)?.deployment
  const v1 = await read()
  assert.equal(await submit(1), id)
  assert.equal((await read()).release, v1.release, 'asking again for the same version leaves an open Publish window working')
  const path = '/' + id + '/publish'
  assert.equal((await call(path, v1, 'sam')).statusCode, 403)
  assert.equal((await call(path, { ...v1, viewers: ['outsider@example.com'] })).statusCode, 403)
  denyDns = true
  const denied = await call(path, v1)
  assert.equal(denied.statusCode, 424)
  assert.match(denied.json().error.message, /GET dns_records .*403, 10000/)
  assert.ok(!denied.body.includes('confidential-test-value'))
  denyDns = false
  assert.deepEqual((await call(path, v1)).json(), { publishing: true })
  assert.equal((await call('/' + id)).json().publishing, true)
  assert.equal(await phase(), 'domain')
  assert.equal((await call(path, v1)).statusCode, 409)
  await resumePublish(id)
  assert.equal(uploads.length, 1)
  assert.ok(!uploads[0].includes('Expenses'))
  protectedHost = true
  await resumePublish(id)
  const status = await call('/' + id + '/status')
  assert.deepEqual(status.json(), { publishing: false, published: v1.release })
  assert.equal(await phase(), undefined)
  await resumePublish(id)
  assert.equal(host, 'expenses.internal.example.com')
  assert.match(uploads.at(-1)!, /Expenses/)
  assert.ok(!uploads.at(-1)!.includes('confidential-test-value'))
  assert.equal((await call(path, v1)).statusCode, 409)
  assert.deepEqual(await shared(), { base: null, apps: [] })
  allowed = ['maya@example.com', 'sam@example.com']
  assert.equal((await call(path, { ...await read(), viewers: allowed })).statusCode, 200)
  allowed = ['maya@example.com']
  const invited = await shared()
  assert.equal(invited.apps[0].id, id)
  assert.equal(invited.apps[0].live, 1)
  assert.equal(invited.apps[0].release, undefined)
  assert.equal(invited.apps[0].resources, undefined)
  assert.equal(invited.apps[0].viewers, undefined)
  assert.equal((await call('/' + id, undefined, 'sam')).statusCode, 403)
  while ((await db.selectFrom('team_app').select('lease').executeTakeFirstOrThrow()).lease) await sleep(10)
  assert.deepEqual((await call('/' + id)).json().code, { remote: null, note: null, reconnect: true })
  const stale = await read()
  await make({ artifact, ver: 1, files: [{ path: 'index.html', text: '<h1>New version</h1>' }] })
  assert.equal((await call(path, stale)).statusCode, 409)
  assert.deepEqual(new Set(phases), new Set(['domain']), 'the list says it’s publishing while the upload runs')
  assert.equal(await submit(2), id)
  assert.deepEqual(await lookup(), [{ id, title: 'Expenses', draftVersion: 2, liveVersion: 1, url: 'https://' + host }])
  assert.deepEqual(await shared(), invited)
  assert.deepEqual(await botApps('ag_other'), [])
  denyUpload = true
  assert.equal((await call(path, await read())).statusCode, 424)
  denyUpload = false
  assert.doesNotMatch(uploads.at(-1)!, /Offline/, 'a failed update leaves the live version running')
  assert.equal((await lookup())[0].liveVersion, 1)
  assert.equal((await call(path, await read())).statusCode, 200)
  assert.deepEqual(await shared(), { base: null, apps: [] })
  assert.equal(databases, 1)
  assert.match(uploads.at(-1)!, /New version/)
  assert.deepEqual(renewed.at(-1), ['maya@example.com'])
  assert.deepEqual(signInChanges, [])
  await settings.setWebsite('https://acme.example')
  const returnTo = async (url: string) => {
    auth = new URL(url)
    const back = await call('/callback?state=' + auth.searchParams.get('state') + '&code=abc')
    assert.equal(back.statusCode, 302, back.body)
    return new URL(back.headers.location!, 'https://app.example').searchParams
  }
  const saved = () => db.selectFrom('app_hosting').select('config').executeTakeFirstOrThrow()
  const chooseSignIn = async () => {
    signInChanges.length = 0
    const ticket = (await returnTo((await call('/authorize', { id })).json().url)).get('ticket')
    const { base, left } = (await call('/connect', { ticket, zone: zone.id, signIn: true })).json()
    assert.equal(base, 'internal.example.com')
    return left
  }
  const changed = () => signInChanges.map((change) => (change as { method: string }).method)
  denySignIn = '/access/organizations /access/identity_providers'
  assert.equal(await chooseSignIn(), 'none')
  assert.equal((await call(path, await read())).statusCode, 200)
  denySignIn = '/access/organizations'
  assert.equal(await chooseSignIn(), 'codes')
  denySignIn = '/access/identity_providers'
  assert.equal(await chooseSignIn(), 'design')
  denySignIn = ''
  icon = 500
  assert.equal(await chooseSignIn(), 'later', 'what broke by itself is tried again, with the approval the person gave')
  assert.deepEqual(changed(), ['POST'])
  icon = 404
  assert.equal(await chooseSignIn(), null)
  const colors = { background_color: '#f4f4f6', text_color: '#0b0b0c' }
  assert.ok(signInChanges.some((change) => isDeepStrictEqual(change, { method: 'PATCH', name: 'Acme', login_design: colors })))
  icon = 200
  accessApps = [{ id: 'access', type: 'self_hosted' }, wiki]
  assert.equal(await chooseSignIn(), null)
  assert.deepEqual(changed(), ['PATCH'])
  accessApps = [{ id: 'access', type: 'self_hosted' }]
  design = { header_text: 'Welcome' }
  assert.equal(await chooseSignIn(), null)
  assert.deepEqual(signInChanges, [{ method: 'POST', name: 'One-time PIN login', type: 'onetimepin', config: {} }])
  design = {}
  providers = [{ type: 'onetimepin', name: '' }, { type: 'okta', name: 'Okta' }, { type: 'cloudflare', name: 'Cloudflare', config: { restrict_to_account_members: true } }]
  assert.equal(await chooseSignIn(), null)
  assert.equal(signInChanges.length, 1)
  assert.partialDeepStrictEqual(signInChanges[0], { method: 'PATCH', name: 'Acme', login_design: colors })
  assert.match(JSON.stringify(signInChanges[0]), /logo_path.*acme\.example/)
  const ways = ['an email code', 'Okta', 'a login to your Cloudflare account']
  assert.deepEqual((await call('/sign-in')).json(), { ways, offer: { design: true, codes: false, others: false } })
  signInChanges.length = 0
  orgName = 'Acme Inc'
  await settings.setWebsite(null)
  const before = await saved()
  const { url } = (await call('/authorize', { id, signIn: true })).json()
  assert.equal(new URL(url).searchParams.get('scope'), signInScopes)
  const query = await returnTo(url)
  assert.deepEqual([query.get('canceled'), query.get('id')], [null, id])
  assert.deepEqual(await saved(), before)
  assert.equal((signInChanges[0] as { name?: string }).name, undefined, 'a name the team chose stays')
  assert.match(JSON.stringify(signInChanges[0]), /logo_path.*example\.com/, 'the logo comes from the apps’ own domain')
  design = { header_text: 'Welcome' }
  assert.deepEqual((await call('/sign-in')).json(), { ways, offer: null })
  assert.equal((await call('/sign-in', undefined, 'sam')).statusCode, 403)
  const expired = { ...JSON.parse(unseal((await saved()).config)), expires: 0 }
  await db.updateTable('app_hosting').set({ config: seal(JSON.stringify(expired)) }).execute()
  assert.deepEqual((await Promise.all([call('/sign-in'), call('/sign-in')])).map((r) => r.statusCode), [200, 200])
  assert.equal(refreshes, 1)
  await orgScope.run('org_another', async () => {
    assert.equal(await db.selectFrom('app_hosting').selectAll().executeTakeFirst(), undefined)
    assert.equal(await db.selectFrom('team_app').selectAll().executeTakeFirst(), undefined)
  })
  await db.updateTable('member').set({ removed_at: new Date() }).where('id', '=', 'usr_maya').execute()
  await refreshViewers()
  assert.deepEqual(renewed.at(-1), [])
  await db.updateTable('member').set({ removed_at: null }).where('id', '=', 'usr_maya').execute()
  const { release } = await read()
  assert.equal((await call('/' + id + '/unpublish', { release, host })).statusCode, 200)
  assert.match(uploads.at(-1)!, /Offline/)
  assert.equal((await lookup())[0].url, null)
  protectedHost = false
  const final = await read()
  assert.deepEqual((await call(path, final)).json(), { publishing: true })
  protectedHost = true
  await db.updateTable('member').set({ removed_at: new Date() }).where('id', '=', 'usr_maya').execute()
  await assert.rejects(resumePublish(id), /Only active teammates/)
  await db.updateTable('member').set({ removed_at: null }).where('id', '=', 'usr_maya').execute()
  assert.equal(await phase(), 'failed')
  await resumePublish(id)
  assert.equal((await call('/' + id)).json().publishing, false)
  assert.match(uploads.at(-1)!, /Offline/)
  const blank = await make({ title: '\u3164', files: [{ path: 'index.html', text: '<h1>Blank</h1>' }] })
  assert.ok(!(await tools.callTool({ name: 'request_publish', arguments: { artifact: blank, ver: 1 } })).isError)
  assert.equal((await db.selectFrom('team_app').select('title').where('artifact', '=', blank).executeTakeFirstOrThrow()).title, 'Team app')
  const remove = (release: string, who = 'maya') => server.inject({
    url: '/api/team-apps/' + id, method: 'DELETE', headers: { cookie: 'openhut_session=tok-' + who }, payload: { release },
  })
  assert.equal((await call(path, await read())).statusCode, 200)
  const draft = async (ver: number) => {
    await make({ artifact, ver: ver - 1, files: [{ path: 'index.html', text: `<h1>Version ${ver}</h1>` }] })
    const result = await tools.callTool({ name: 'request_publish', arguments: { artifact, ver, origin: { platform: 'api_server', chat_id: 'th_opsapp01' } } })
    assert.match(result.content[0].text, /\/bots\/ag_ops\/a\/art_\w+\nAsked for approval \(ask_\w+\): Publish Expenses\./)
    return db.selectFrom('ask').selectAll().where('kind', '=', 'publish_app').orderBy('created_at', 'desc').executeTakeFirstOrThrow()
  }
  const maya = { id: 'usr_maya', email: 'maya@example.com', role: 'admin' } as const
  await db.insertInto('thread').values({ id: 'th_opsapp01', agent_id: 'ag_ops', title: 'Expenses app', origin: '{}' }).execute()
  const replaced = await draft(3)
  const wanted = await draft(4)
  assert.equal((await asks.approve({ actor: maya, id: replaced.id })).status, 'expired', 'a newer draft takes the old Publish button away')
  assert.equal((await lookup()).find((app: { id: string }) => app.id === id).liveVersion, 2)
  assert.equal((await asks.approve({ actor: maya, id: wanted.id })).status, 'done')
  assert.deepEqual((await lookup()).find((app: { id: string }) => app.id === id), { id, title: 'Expenses', draftVersion: 4, liveVersion: 4, url: 'https://' + host })
  assert.deepEqual(renewed.at(-1), ['maya@example.com'], 'the same people keep access')
  assert.match(uploads.at(-1)!, /Version 4/)
  const byHand = await draft(5)
  assert.equal((await call(path, await read())).statusCode, 200)
  assert.equal((await asks.get({ actor: maya, id: byHand.id })).status, 'done', 'publishing in Apps answers the card')
  await make({ artifact, ver: 5, note: 'Bigger grid', files: [{ path: 'index.html', text: '<h1>Version 6</h1>' }] })
  const followed = (await call('/' + id)).json()
  assert.deepEqual([followed.version, followed.note, followed.live], [6, 'Bigger grid', 5], 'the draft to publish is the page on the screen, even when the bot only saved it')
  const latest = (await call('/')).json().apps.find((app: { id: string }) => app.id === id).release
  assert.equal((await remove(latest, 'sam')).statusCode, 403)
  assert.equal((await remove(final.release)).statusCode, 409)
  await db.updateTable('team_app').set({ lease: 'git_busy', locked_until: new Date(Date.now() + 60000) }).where('id', '=', id).execute()
  assert.equal((await remove(latest)).statusCode, 409)
  await db.updateTable('team_app').set({ lease: null, locked_until: null }).where('id', '=', id).execute()
  denyUpload = true
  assert.equal((await remove(latest)).statusCode, 424)
  assert.doesNotMatch(uploads.at(-1)!, /Offline/)
  assert.equal((await call('/' + id)).json().live, 5)
  denyUpload = false
  const wish = async (how: string) => {
    const said = (await tools.callTool({ name: 'take_down_app', arguments: { app: id, how, origin: { platform: 'api_server', chat_id: 'th_opsapp01' } } })).content[0].text
    return { said, ask: await db.selectFrom('ask').selectAll().where('kind', '=', how + '_app').where('status', '=', 'open').executeTakeFirst() }
  }
  const off = await wish('unpublish')
  assert.match(off.said, /Asked for approval \(ask_\w+\): Unpublish Expenses\./)
  assert.equal((await call('/' + id)).json().live, 5, 'nothing changes before the OK')
  const ownedBy = (owner_id: string) => db.updateTable('agent').set({ owner_id }).where('id', '=', off.ask!.agent_id).execute()
  await ownedBy('usr_sam')
  await assert.rejects(asks.approve({ actor: { id: 'usr_sam', email: 'sam@example.com', role: 'member' }, id: off.ask!.id }), /Only an admin/)
  assert.equal((await call('/' + id)).json().live, 5, 'the bot’s owner can’t approve it unless they are an admin')
  await ownedBy('usr_maya')
  assert.equal((await asks.approve({ actor: maya, id: off.ask!.id })).status, 'done')
  assert.equal((await call('/' + id)).json().live, null)
  assert.match(uploads.at(-1)!, /Offline/)
  assert.match((await wish('unpublish')).said, /isn’t live/)
  const gone = await wish('delete')
  assert.match(gone.said, /Delete Expenses/)
  assert.equal((await asks.approve({ actor: maya, id: gone.ask!.id })).status, 'done')
  assert.equal((await call('/' + id)).statusCode, 404)
  assert.equal(await db.selectFrom('artifact').select('id').where('id', '=', artifact).executeTakeFirst(), undefined)
  protectedHost = false
  const waiting = await make({ title: 'Expenses', files: [{ path: 'index.html', text: '<h1>First</h1>' }] })
  assert.ok(!(await tools.callTool({ name: 'request_publish', arguments: { artifact: waiting, ver: 1 } })).isError)
  const app = () => db.selectFrom('team_app').selectAll().where('artifact', '=', waiting).executeTakeFirstOrThrow()
  const first = await app()
  const { host: address, release: approved } = (await call('/' + first.id)).json()
  assert.deepEqual((await call('/' + first.id + '/publish', { host: address, release: approved, viewers: ['maya@example.com'] })).json(), { publishing: true })
  await make({ artifact: waiting, ver: 1, files: [{ path: 'index.html', text: '<h1>Second</h1>' }] })
  const tooSoon = await tools.callTool({ name: 'request_publish', arguments: { artifact: waiting, ver: 2 } })
  assert.match(tooSoon.content[0].text, /still going live/)
  assert.equal((await app()).release, approved, 'a new version leaves the publish that waits for its address alone')
  protectedHost = true
  await resumePublish(first.id)
  assert.match(uploads.at(-1)!, /First/)
  while ((await app()).version !== 2) await sleep(10)
  assert.equal((await app()).live, 1, 'the approved version goes live, then the new one is the draft')
  await db.deleteFrom('team_app').where('id', '=', first.id).execute()
  const remaining = (await call('/')).json().apps
  assert.deepEqual(remaining.map((app: { artifact: string }) => app.artifact), [blank])
  await db.deleteFrom('app_hosting').execute()
  assert.equal((await server.inject({ url: '/api/team-apps/' + remaining[0].id, method: 'DELETE', headers: { cookie: 'openhut_session=tok-maya' }, payload: { release: remaining[0].release } })).statusCode, 200)
  assert.deepEqual(await lookup(), [])
  t.diagnostic('Access pending → offline until the saved approval can resume. Member → 403. Stale approval → 409. Two versions, one D1, then offline.')
})

test('an icon saved as base64, encoded or raw reaches the phone as the same readable SVG', () => {
  const svg = `<svg width='100%'><path fill='#1E3A8A'/></svg>`
  const links = [`;base64,${Buffer.from(svg).toString('base64')}`, `,${encodeURIComponent(svg)}`, `,${svg}`, `;charset=utf-8,${encodeURIComponent(svg)}`]
  for (const link of links) assert.equal(decodeURIComponent(iconOf(`data:image/svg+xml${link}`).slice('data:image/svg+xml,'.length)), svg)
})
