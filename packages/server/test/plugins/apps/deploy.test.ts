import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, before, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import Fastify from 'fastify'
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod'
import { Miniflare, convertV4MiniflareOptions } from 'miniflare'
import type { McpScope } from '@openhut/common/team/mcp.ts'
import { answerErrors } from '../../../src/server/platform/http-error.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { orgScope } from '../../../src/server/platform/org-scope.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { removal } from '../../../src/server/bots/removal.ts'
import { apiFor } from '../../../src/server/remote/api.ts'
import { remoteTools } from '../../../src/server/remote/tools.ts'
import { appsController } from '../../../src/plugins/apps/index.ts'
import { artifactController } from '../../../src/plugins/artifacts/routes.ts'
import type { Caller } from '../../../src/server/team/identity.ts'
import { botTools } from '../../helpers/bot-tools.ts'
import { addPeople } from '../../server/people.ts'
import { ARTIFACTS } from './fake-git.ts'

const admin: Caller = { id: 'usr_maya', email: 'maya@example.com', role: 'admin' }
const omar: Caller = { id: 'usr_omar', email: 'omar@example.com', role: 'member' }
const sam: Caller = { id: 'usr_sam', email: 'sam@example.com', role: 'member' }
const org = { zone: 'z', account: 'a', base: 'internal.example.com', issuer: 'https://acme.cloudflareaccess.com', token: 'account-test-token', expires: Date.now() + 3600_000 }
const real = globalThis.fetch
const sent = new Map<string, string>()
const access: string[][] = []
const databases: string[] = []
const domains = new Map<string, string>()
const policies = new Map<string, string>()
let unavailable = ''
let waitingFor = ''
const app = Fastify()
let mf: Miniflare
let gitAllowed = true
let full = false
let live: { script: string; metadata: { bindings: { type: string }[]; assets?: { jwt: string; config: object } } } | undefined
let manifest: Record<string, { hash: string; size: number }> = {}

const answer = (result: unknown) => Response.json({ success: true, result })
const refuse = (status: number, code = 10000) => Response.json({ success: false, errors: [{ code }] }, { status })

async function cloudflare(path: string, init?: RequestInit): Promise<Response> {
  const method = init?.method ?? 'GET'
  const leased = await db.selectFrom('team_app').select(['id', 'slug']).where('lease', 'is not', null).executeTakeFirst()
  const name = 'oh-' + leased?.id.replace('_', '-')
  if (path.startsWith('/access/apps')) {
    if (method === 'GET' && path.includes('?')) return answer([])
    if (method === 'GET') return answer({ domain: policies.get(path.slice('/access/apps/'.length)) })
    const { domain, policies: rules } = JSON.parse(String(init!.body))
    access.push(rules[0].include.map((each: { email: { email: string } }) => each.email.email))
    policies.set(domain, domain)
    return answer({ id: domain, aud: 'aud-' + domain, domain })
  }
  if (path === '/workers/domains' && method === 'PUT') {
    const { hostname, service } = JSON.parse(String(init!.body))
    assert.equal(domains.has(hostname), false)
    domains.set(hostname, service)
    return answer({ id: hostname })
  }
  if (path.startsWith('/workers/domains/')) {
    const hostname = path.slice('/workers/domains/'.length)
    return answer({ hostname, service: domains.get(hostname) })
  }
  if (path.startsWith('/d1/database') && path.endsWith('/query')) return answer([{ success: true }])
  if (path.startsWith('/d1/database?')) return answer(Array.from({ length: full ? 10 : 1 }, () => ({})))
  if (path === '/d1/database') return full ? refuse(400, 7406) : answer({ uuid: 'db' + databases.push(name) })
  if (path.endsWith('/subdomain')) return answer({ enabled: false, previews_enabled: false })
  if (path.endsWith('/assets-upload-session')) {
    ({ manifest } = JSON.parse(String(init!.body)))
    return answer({ jwt: 'upload', buckets: Object.values(manifest).map((file) => [file.hash]) })
  }
  if (path === '/workers/assets/upload?base64=true') {
    assert.equal(new Headers(init!.headers).get('authorization'), 'Bearer upload')
    for (const [hash, file] of init!.body as FormData) sent.set(hash, Buffer.from(await (file as Blob).text(), 'base64').toString())
    return answer(Object.values(manifest).every((file) => sent.has(file.hash)) ? { jwt: 'complete' } : {})
  }
  if (init?.body instanceof FormData) live = { script: await (init.body.get('index.js') as Blob).text(), metadata: JSON.parse(init.body.get('metadata') as string) }
  return answer([])
}

before(async () => {
  mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: ARTIFACTS, compatibilityDate: '2026-06-01', artifacts: { ARTIFACTS: { namespace: 'openhut' } } }))
  await mf.ready
  await migrate()
  await addPeople([admin, omar, sam].map((each) => ({ ...each, name: each.email.split('@')[0]!.replace(/^./, (letter) => letter.toUpperCase()) })))
  for (const [id, shared] of [['ag_ops', true], ['ag_secret', false]] as const) await db.insertInto('agent').values({ id, name: id, owner_id: admin.id, shared, instructions: '#', model: 'sonnet', net: shared ? 120 : 121, channel_key: seal('k'.repeat(48)) }).execute()
  await db.insertInto('app_hosting').values({ id: orgScope.current(), config: seal(JSON.stringify(org)) }).execute()
  answerErrors(app)
  app.setValidatorCompiler(validatorCompiler)
  app.setSerializerCompiler(serializerCompiler)
  await app.register(appsController, { prefix: '/api/team-apps' })
  await app.register(artifactController, { prefix: '/api/artifacts' })
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input))
    if (url.hostname === '127.0.0.1') return real(input, init)
    if (url.hostname === waitingFor) return new Response('Waiting', { status: 403 })
    if (url.pathname.endsWith('/dns_records') && url.searchParams.get('name') === unavailable) return answer([{}])
    if (url.hostname.endsWith(org.base)) return Response.redirect(org.issuer + '/login')
    assert.equal(url.hostname, 'api.cloudflare.com')
    const path = url.href.split('/accounts/a')[1] ?? ''
    if (!path.startsWith('/artifacts/')) return cloudflare(path, init)
    if (!gitAllowed) return refuse(403)
    return mf.dispatchFetch(url.href, { method: init?.method, body: init?.body as string }) as unknown as Response
  }
})
after(async () => {
  globalThis.fetch = real
  await app.close()
  await mf.dispose()
})

const row = (id: string) => db.selectFrom('team_app').selectAll().where('id', '=', id).executeTakeFirstOrThrow()
const settled = async (id: string) => {
  do await sleep(100)
  while ((await row(id)).lease)
}
const as = (caller: Caller, scopes: McpScope[] = ['read', 'deploy']) => {
  const access = { caller, app: 'Claude Code', scopes: new Set(scopes) }
  const tools = remoteTools({ access, api: apiFor({ app, access }) })
  const call = async (name: string, input: object = {}) => {
    const result = await tools[name]!.run(input as never)
    return JSON.parse(typeof result === 'string' ? result : result.text)
  }
  return { tools, call, api: apiFor({ app, access: { caller, scopes: new Set<McpScope>(['read', 'manage', 'deploy']) } }) }
}

function checkout({ address, key }: { address: string; key: string }) {
  const dir = mkdtempSync(join(tmpdir(), 'coding-app-'))
  const run = (...args: string[]) =>
    execFileSync('git', ['-c', 'credential.helper=', '-c', 'user.name=Omar', '-c', 'user.email=omar@example.com', '-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main', '-c', 'http.extraHeader=Authorization: Bearer ' + key, ...args], { cwd: dir, encoding: 'utf8', stdio: 'pipe' }).trim()
  run('clone', '-q', address, '.')
  return {
    run,
    push(files: Record<string, string | undefined>) {
      for (const [path, text] of Object.entries(files)) {
        if (text === undefined) rmSync(join(dir, path), { recursive: true })
        else {
          mkdirSync(dirname(join(dir, path)), { recursive: true })
          writeFileSync(join(dir, path), text)
        }
      }
      run('add', '-A')
      run('commit', '-qm', 'Change')
      run('push', '-q', 'origin', 'HEAD:main')
      return run('rev-parse', 'HEAD')
    },
  }
}
const site = (text: string) => ({ 'package.json': '{}', 'src/main.ts': '// source', 'dist/index.html': `<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,icon"><title>${text}</title><script type="module" src="./assets/app.js"></script>`, 'dist/assets/app.js': `document.body.textContent = ${JSON.stringify(text)}` })

test('a coding app creates, pushes and deploys an app with no bot; an admin’s goes live, a member’s waits', async () => {
  const mine = as(omar)
  assert.deepEqual(Object.keys(as(omar, ['read']).tools).filter((name) => ['create_app', 'deploy_app'].includes(name)), [], 'without the new permission it can only look')
  const made = await mine.call('create_app', { name: 'Vacation planner' })
  assert.deepEqual([made.status, made.owner.name, made.canDeploy], ['Not deployed', 'Omar', true])
  assert.match(made.rules.join(' '), /deploy_app/)
  assert.equal((await as(omar, ['read']).call('read_app', { app: made.id })).git, undefined, 'the key needs the new permission')
  assert.deepEqual((await as(sam).call('list_apps')).apps, [], 'nobody else sees it')
  await assert.rejects(as(sam).call('deploy_app', { app: made.id, commit: '0'.repeat(40) }), /owner or an admin/)
  await assert.rejects(as(sam).call('read_app', { app: made.id }), /can’t open it/)

  const code = checkout(made.git)
  const noBuild = code.push({ 'package.json': '{}', 'index.html': '<script src="/src/main.ts"></script>' })
  await assert.rejects(mine.call('deploy_app', { app: made.id, commit: noBuild }), /no dist folder/)
  await assert.rejects(mine.call('deploy_app', { app: made.id, commit: 'a'.repeat(40) }), /isn’t in the app’s Git repo/)
  const wrongPaths = code.push({ 'dist/index.html': '<script src="/assets/app.js"></script>' })
  await assert.rejects(mine.call('deploy_app', { app: made.id, commit: wrongPaths }), /relative paths/)
  const first = code.push(site('One'))
  assert.equal((await row(made.id)).version, 0, 'a push alone changes nothing')
  await assert.rejects(mine.call('deploy_app', { app: made.id, commit: first, people: ['stranger@example.com'] }), /stranger@example.com isn’t a teammate/)

  const waiting = await mine.call('deploy_app', { app: made.id, commit: first, people: [omar.email, sam.email] })
  assert.deepEqual([waiting.status, waiting.url], ['waiting', undefined])
  assert.match(waiting.review, new RegExp('/apps\\?open=team-apps&id=' + made.id + '$'))
  assert.equal(live, undefined, 'a member puts nothing live')
  await assert.rejects(mine.api({ path: '/api/team-apps/' + made.id }), /owner or an admin/)
  type Review = { files: number; pushed: string; viewers: string[]; owner: object; bot: string; release: string; host: string; artifact: string; code: { note: string | null } }
  const review = () => as(admin).api<Review>({ path: '/api/team-apps/' + made.id })
  const draft = await review()
  assert.partialDeepStrictEqual(draft, { files: 2, pushed: 'Omar pushed them with Claude Code.', viewers: [omar.email, sam.email], owner: { name: 'Omar', email: omar.email }, bot: '' })
  assert.equal((await mine.api<{ canManage: boolean }>({ path: '/api/artifacts/' + draft.artifact })).canManage, true, 'its owner can open the draft')
  await assert.rejects(as(sam).api({ path: '/api/artifacts/' + draft.artifact }), /can’t open it/)

  await as(admin).api({ method: 'POST', path: `/api/team-apps/${made.id}/publish`, body: { release: draft.release, host: draft.host, viewers: draft.viewers } })
  await settled(made.id)
  assert.deepEqual(live!.metadata.assets, { jwt: 'complete', config: { run_worker_first: true, not_found_handling: 'none' } })
  assert.deepEqual(live!.metadata.bindings.map((each) => each.type), ['d1', 'assets'])
  assert.deepEqual(Object.keys(manifest).sort(), ['/assets/app.js', '/index.html'])
  assert.match([...sent.values()].join(), /textContent = "One"/)
  assert.doesNotMatch(live!.script, /<title>One/, 'the page is a file, not part of the Worker')
  assert.partialDeepStrictEqual(await mine.call('read_app', { app: made.id }), { status: 'Live', commit: first, people: [omar.email, sam.email] })
  assert.equal((await as(sam).call('read_app', { app: made.id })).commit, undefined, 'someone who can only open it sees the link')
  assert.equal(code.run('ls-remote', 'origin', 'main').split('\t')[0], first, 'going live leaves the repo alone')

  const second = code.push(site('Two'))
  const now = await as(admin).call('deploy_app', { app: made.id, commit: second })
  assert.deepEqual([now.status, now.url], ['live', 'https://' + draft.host])
  await settled(made.id)
  assert.deepEqual(access.at(-1), [omar.email, sam.email], 'leaving people out keeps them')
  const back = await as(admin).call('deploy_app', { app: made.id, commit: first })
  assert.equal(back.status, 'live')
  await settled(made.id)
  assert.equal((await mine.call('read_app', { app: made.id })).commit, first, 'an older commit is the way back')
  assert.equal(databases.length, 1)
  assert.equal((await mine.api<{ apps: { icon: string }[] }>({ path: '/api/team-apps/' })).apps[0]!.icon, 'data:image/svg+xml,icon', 'the icon is found with the type Vite writes before it')
  assert.equal((await review()).code.note, null)

  const page = code.push({ 'dist': undefined, 'package.json': undefined, 'src': undefined, 'index.html': '<h1>One page</h1>' })
  await as(admin).call('deploy_app', { app: made.id, commit: page })
  await settled(made.id)
  assert.equal(live!.metadata.assets, undefined)
  assert.match(live!.script, /<h1>One page/)
  assert.equal((await review()).pushed, 'Maya pushed it with Claude Code.')
})

test('a bot can be assigned, changes the built files, and the app outlives it', async () => {
  const mine = as(omar)
  const { id, git } = await mine.call('create_app', { name: 'Lunch' })
  const code = checkout(git)
  await as(admin).call('deploy_app', { app: id, commit: code.push(site('Soup')), people: [omar.email] })
  await settled(id)
  const assign = (who: Caller, bot: string) => as(who).api({ method: 'PATCH', path: '/api/team-apps/' + id, body: { bot } })
  await assert.rejects(assign(sam, 'ag_ops'), /owner or an admin/)
  await assert.rejects(assign(omar, 'ag_secret'), /give you access/)
  assert.deepEqual(await assign(omar, 'ag_ops'), { id, bot: 'ag_ops' })

  await as(admin).api({ method: 'PATCH', path: '/api/team-apps/' + id, body: { bot: 'ag_secret' } })
  assert.equal((await mine.api<{ canManage: boolean }>({ path: '/api/artifacts/' + (await row(id)).artifact })).canManage, true, 'the owner keeps their app when an admin picks a bot they can’t use')
  await assign(admin, 'ag_ops')
  const bot = await botTools('ag_ops')
  const run = async (name: string, args: Record<string, unknown>) => {
    const { content, isError } = await bot.callTool({ name, arguments: args })
    assert.ok(!isError, content[0]!.text)
    return content[0]!.text
  }
  const { artifact } = await row(id)
  const { ver } = JSON.parse(await run('read_artifact', { artifact }))
  await run('publish_artifact', { artifact, ver, note: 'Add bread', files: [{ path: 'assets/app.js', text: 'document.body.textContent = "Soup and bread"' }] })
  await run('request_publish', { artifact, ver: ver + 1 })
  const { release, host, files, pushed } = await as(admin).api<{ release: string; host: string; files: number; pushed: string | null }>({ path: '/api/team-apps/' + id })
  assert.deepEqual([files, pushed], [2, null])
  code.push({ 'README.md': 'Not deployed' })
  await as(admin).api({ method: 'POST', path: `/api/team-apps/${id}/publish`, body: { release, host, viewers: [omar.email] } })
  await settled(id)
  assert.match([...sent.values()].join(), /Soup and bread/)
  code.run('pull', '-q')
  assert.deepEqual(code.run('log', '-2', '--format=%an %s').split('\n'), ['ag_ops Add bread', 'Omar Change'], 'the bot’s change is a commit on top')
  assert.match(code.run('show', 'HEAD:dist/assets/app.js'), /Soup and bread/)
  assert.equal(code.run('show', 'HEAD:src/main.ts'), '// source')

  for (const leave of removal.all()) await leave('ag_ops')
  await db.deleteFrom('agent').where('id', '=', 'ag_ops').execute()
  const left = await row(id)
  assert.deepEqual([left.bot, left.owner, !!left.live], ['', omar.id, true])
  assert.equal((await mine.api<{ canManage: boolean }>({ path: '/api/artifacts/' + left.artifact })).canManage, true)
  assert.equal((await as(admin).call('deploy_app', { app: id, commit: code.push(site('Salad')) })).status, 'live')
})

test('an admin can give a legacy app a readable address without replacing its links, Git or data', async () => {
  const mine = as(admin)
  const { id, git } = await mine.call('create_app', { name: 'Ops' })
  const { slug, resources } = await row(id)
  const repo = JSON.parse(resources)
  delete repo.address
  await db.deleteFrom('team_app_address').where('app', '=', id).execute()
  await db.updateTable('team_app').set({ resources: JSON.stringify(repo) }).where('id', '=', id).execute()
  const code = checkout(git)
  const before = await mine.call('deploy_app', { app: id, commit: code.push(site('Ops')) })
  await settled(id)
  const prior = await row(id)
  const saved = JSON.parse(prior.resources)
  const [legacy] = saved.links
  delete saved.links
  await db.updateTable('team_app').set({ resources: JSON.stringify({ ...saved, access: legacy.access, domain: legacy.domain }) }).where('id', '=', id).execute()
  const host = slug + '.' + org.base
  assert.equal(before.url, 'https://' + host)
  const path = '/api/team-apps/' + id
  const change = (address: string, actor = admin) => as(actor).api({ path: path + '/publish', method: 'POST', body: { host, release: prior.release, address, viewers: [admin.email] } })
  await assert.rejects(change('ops', sam), /owner or an admin/)
  await assert.rejects(change('www'), /reserved/)
  await assert.rejects(change('ops.other'), /hyphens|destination/)
  const duplicate = await mine.call('create_app', { name: 'Other project' })
  await assert.rejects(change('other-project'), /Another app/)
  assert.notEqual(duplicate.id, id)
  unavailable = 'occupied.' + org.base
  await assert.rejects(change('occupied'), /already in use/)
  assert.ok(!policies.has(unavailable))
  assert.equal(await db.selectFrom('team_app_address').select('app').where('name', '=', 'occupied').executeTakeFirst(), undefined)
  const fresh = 'ops.' + org.base
  waitingFor = fresh
  assert.deepEqual(await change('ops'), { publishing: true })
  assert.equal((await mine.call('read_app', { app: id })).url, before.url)
  waitingFor = ''
  const { resumePublish } = await import('../../../src/plugins/apps/apps.ts')
  await resumePublish(id)
  const updated = await mine.call('read_app', { app: id })
  assert.equal(updated.url, 'https://' + fresh)
  assert.equal(updated.git.address, git.address)
  assert.equal((await row(id)).slug, slug)
  assert.equal(JSON.parse((await row(id)).resources).database, saved.database)
  assert.equal(domains.get(fresh), domains.get(host))
  assert.ok(live!.script.includes('aud-' + host))
  assert.ok(live!.script.includes('aud-' + fresh))
  const next = await mine.call('deploy_app', { app: id, commit: code.push(site('Changed')), people: [omar.email] })
  assert.equal(next.url, updated.url)
  assert.deepEqual(access.slice(-2), [[omar.email], [omar.email]])
  const other = await as(sam).call('create_app', { name: 'Ops' })
  assert.equal(JSON.parse((await row(other.id)).resources).address, 'ops-2')
  assert.notEqual(other.git.address, git.address)
})

test('it says plainly when Cloudflare has no room, no Git or no connection', async () => {
  const { id, git } = await as(admin).call('create_app', { name: 'Eleventh' })
  full = true
  await assert.rejects(as(admin).call('deploy_app', { app: id, commit: checkout(git).push(site('No room')) }), /free Cloudflare account holds 10/)
  full = false
  gitAllowed = false
  await assert.rejects(as(admin).call('create_app', { name: 'No Git' }), /reconnects Cloudflare once/)
  assert.match((await as(admin).call('read_app', { app: id })).git.problem, /reconnects Cloudflare once/)
  gitAllowed = true
  await db.deleteFrom('app_hosting').execute()
  await assert.rejects(as(admin).call('create_app', { name: 'Not connected' }), /Connect Cloudflare first/)
})
