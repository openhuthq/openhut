import { test } from 'node:test'
import assert from 'node:assert/strict'
import Fastify from 'fastify'
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod'
import { serverAppController, serverAppService } from '../../../src/plugins/github/server-app.ts'
import { connectionAuthorizationService } from '../../../src/plugins/connections/connection-authorization-service.ts'
import { migrate } from '../../../src/server/platform/db.ts'
import { settings } from '../../../src/server/platform/settings.ts'
import { config } from '../../../src/server/platform/config.ts'
import { orgScope } from '../../../src/server/platform/org-scope.ts'
import { addPeople } from '../../server/people.ts'

await migrate()
await addPeople([{ id: 'usr_ghappadm', email: 'admin@example.com', name: 'Ada', role: 'owner', removed_at: null }, { id: 'usr_ghappmem', email: 'mo@example.com', name: 'Mo', role: 'member', removed_at: null }])
const admin = { id: 'usr_ghappadm', email: 'admin@example.com', role: 'owner' as const }
const member = { id: 'usr_ghappmem', email: 'mo@example.com', role: 'member' as const }

test('with no server app, a member asks an admin, GitHub can\'t be connected, and only an admin starts the setup', async () => {
  await assert.rejects(connectionAuthorizationService.create({ actor: member, kind: 'github' }), /Settings › Admin › GitHub/)
  assert.equal((await serverAppService.ask({ actor: member })).asked, true)
  await serverAppService.ask({ actor: member })
  assert.deepEqual((await serverAppService.get({ actor: admin })).askedBy, ['Mo'])
  assert.deepEqual((await serverAppService.get({ actor: member })).askedBy, [])
  await assert.rejects(serverAppService.create({ actor: member, owner: 'acme', name: 'acme-openhut' }), /owner or an admin/)
})

test('one owner field: an organization gets its own create page, a person or a blank owner the signed-in account\'s, and an unknown one is refused', async (t) => {
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    const path = new URL(input).pathname
    if (path === '/users/acme') return Response.json({ type: 'Organization' })
    if (path === '/users/mo') return Response.json({ type: 'User' })
    return new Response('{}', { status: 404 })
  })
  const app = Fastify()
  app.setValidatorCompiler(validatorCompiler)
  app.setSerializerCompiler(serializerCompiler)
  await app.register(serverAppController, { prefix: '/api/github-app' })
  const target = async (owner?: string) => {
    const { url } = await serverAppService.create({ actor: admin, owner, name: 'x-openhut' })
    return (await app.inject({ method: 'GET', url: `/api/github-app/launch?state=${new URL(url).searchParams.get('state')}` })).body
  }
  assert.match(await target('acme'), /github.com\/organizations\/acme\/settings\/apps\/new/)
  assert.match(await target('mo'), /action="https:\/\/github.com\/settings\/apps\/new/)
  assert.match(await target(), /action="https:\/\/github.com\/settings\/apps\/new/)
  await assert.rejects(serverAppService.create({ actor: admin, owner: 'nobody', name: 'x' }), /no account named nobody/)
})

test('the setup posts the manifest to GitHub, and the callback stores the app and goes straight on to installing it; connecting then installs it', async (t) => {
  const app = Fastify()
  app.setValidatorCompiler(validatorCompiler)
  app.setSerializerCompiler(serializerCompiler)
  await app.register(serverAppController, { prefix: '/api/github-app' })
  t.mock.method(globalThis, 'fetch', async () => Response.json({ type: 'Organization' }))
  const { url } = await serverAppService.create({ actor: admin, owner: 'acme', name: 'acme-openhut' })
  const state = new URL(url).searchParams.get('state')
  const launch = await app.inject({ method: 'GET', url: `/api/github-app/launch?state=${state}` })
  assert.match(launch.body, /action="https:\/\/github.com\/organizations\/acme\/settings\/apps\/new\?state=/)
  assert.match(launch.body, /acme-openhut/)
  t.mock.restoreAll()
  t.mock.method(globalThis, 'fetch', async (input: string) => String(input).includes('/app-manifests/')
    ? Response.json({ id: 7, slug: 'acme-openhut', name: 'acme-openhut', pem: 'pem', client_id: 'Iv1', client_secret: 's', owner: { login: 'acme', type: 'Organization', avatar_url: 'https://a/acme' } }, { status: 201 })
    : Response.json({ id: 99 }))
  const back = await app.inject({ method: 'GET', url: `/api/github-app/callback?state=${state}&code=c1` })
  assert.equal(back.statusCode, 302)
  assert.equal(back.headers.location, 'https://github.com/apps/acme-openhut/installations/new')
  assert.match((await app.inject({ method: 'GET', url: `/api/github-app/callback?state=${state}&code=c1` })).body, /expired or was already used/)
  assert.equal(settings.githubApp()?.slug, 'acme-openhut')
  assert.equal((await serverAppService.get({ actor: admin })).app?.avatarUrl, 'https://avatars.githubusercontent.com/in/7')
  assert.deepEqual(settings.githubAsks(), [])
  const started = await connectionAuthorizationService.create({ actor: member, kind: 'github' })
  assert.equal(started.authorizationUrl, `https://github.com/apps/acme-openhut/installations/new?state=${started.id}`)
  const asked = await connectionAuthorizationService.finish({ state: started.id, setup_action: 'request' })
  assert.match(asked.error ?? '', /install request to the account's owner/)
  await assert.rejects(serverAppService.create({ actor: admin, name: 'x' }), /already set up/)
  await serverAppService.remove({ actor: admin })
  assert.equal(settings.githubApp(), undefined)
})

test('a member gives access to picked repositories of an installation; repositories the app can\'t reach are refused', async (t) => {
  await settings.setGithubApp({ id: 7, slug: 'acme-openhut', name: 'acme-openhut', owner: 'acme', ownerType: 'Organization', ownerAvatar: '', pem: (await import('node:crypto')).generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs1', format: 'pem' }).toString(), botId: 99 })
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    const path = new URL(input).pathname
    if (path === '/app/installations') return Response.json([{ id: 5, account: { login: 'acme', type: 'Organization', avatar_url: 'https://a/acme' } }])
    if (path === '/app/installations/5') return Response.json({ id: 5, account: { login: 'acme', type: 'Organization', avatar_url: 'https://a/acme' } })
    if (path === '/installation/repositories') return Response.json({ total_count: 2, repositories: [{ name: 'app' }, { name: 'docs' }] })
    return Response.json({ token: 'ghs_x' }, { status: 201 })
  })
  assert.deepEqual((await serverAppService.installations()).map((each) => each.repositories), [['app', 'docs']])
  await assert.rejects(serverAppService.connect({ actor: member, installationId: 5, repositories: ['secret'] }), /can't reach acme\/secret/)
  const made = await serverAppService.connect({ actor: member, installationId: 5, repositories: ['docs', 'app'] })
  assert.deepEqual([made.name, made.account], ['GitHub', 'acme · 2 repos · acme-openhut[bot]'])
  await settings.setGithubApp(null)
})

test('on Cloud every org uses the GitHub App one admin set up, and sees only the installs GitHub confirms its person made', async (t) => {
  const pem = (await import('node:crypto')).generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs1', format: 'pem' }).toString()
  await orgScope.run('org_admin', () => settings.setGithubApp({ id: 8, slug: 'openhut', name: 'OpenHut', owner: 'openhuthq', ownerType: 'Organization', ownerAvatar: '', pem, botId: 98, clientId: 'Iv1', clientSecret: 's' }))
  Object.assign(config, { cloud: 'https://cloud.test', githubOrg: 'org_admin' })
  t.after(() => Object.assign(config, { cloud: undefined, githubOrg: undefined }))
  const account = { login: 'acme', type: 'Organization', avatar_url: 'https://a/acme' }
  t.mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    const url = new URL(input)
    if (url.pathname === '/login/oauth/access_token') return Response.json(JSON.parse(String(init?.body)).code === 'good' ? { access_token: 'ghu_x' } : { error: 'bad_verification_code' })
    if (url.pathname === '/user/installations') return Response.json({ installations: [{ id: 5 }] })
    if (url.pathname === '/app/installations') return Response.json([{ id: 5, account }, { id: 6, account: { ...account, login: 'other' } }])
    if (url.pathname.startsWith('/app/installations/')) return Response.json({ id: Number(url.pathname.split('/')[3]), account })
    if (url.pathname === '/installation/repositories') return Response.json({ total_count: 1, repositories: [{ name: 'app' }] })
    return Response.json({ token: 'ghs_x' }, { status: 201 })
  })
  assert.equal((await serverAppService.get({ actor: admin })).app?.managed, true)
  assert.deepEqual(await serverAppService.installations(), [])
  const stolen = await connectionAuthorizationService.create({ actor: member, kind: 'github' })
  assert.match((await connectionAuthorizationService.finish({ state: stolen.id, installation_id: '6', code: 'good' })).error ?? '', /can't reach that GitHub install/)
  const bare = await connectionAuthorizationService.create({ actor: member, kind: 'github' })
  assert.match((await connectionAuthorizationService.finish({ state: bare.id, installation_id: '5' })).error ?? '', /didn't say who installed it/)
  const mine = await connectionAuthorizationService.create({ actor: member, kind: 'github' })
  assert.equal(mine.authorizationUrl, `https://github.com/apps/openhut/installations/new?state=${mine.id}`)
  const done = await connectionAuthorizationService.finish({ state: mine.id, installation_id: '5', code: 'good' })
  assert.ok(done.connectionId)
  assert.deepEqual((await serverAppService.installations()).map((each) => each.installationId), [5])
  await assert.rejects(serverAppService.connect({ actor: member, installationId: 6, repositories: ['app'] }), /isn't installed there any more/)
  await assert.rejects(serverAppService.remove({ actor: admin }), /runs this GitHub App for you/)
})
