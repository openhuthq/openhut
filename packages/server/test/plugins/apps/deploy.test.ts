import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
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
import { connectionService } from '../../../src/plugins/connections/connection-service.ts'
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
const stores = new Map<string, DatabaseSync>()
const domains = new Map<string, string>()
const policies = new Map<string, string>()
let unavailable = ''
let waitingFor = ''
const app = Fastify()
let mf: Miniflare
process.env.OPENHUT_CLOUDFLARE_CLIENT_ID = 'test'
let gitAllowed = true
let registration = 'login'
let full = false
let live: { script: string; metadata: { bindings: { type: string }[]; assets?: { jwt: string; config: object } } } | undefined
type ServerUpload = { source: string; metadata: { exports: object; bindings?: object[] } }
const servers = new Map<string, { uploads: ServerUpload[]; keys: Map<string, string> }>()
const botCalls: { url: string; headers: Headers; method?: string; body?: unknown }[] = []
let tokensAllowed = true
let broken = false
let manifest: Record<string, { hash: string; size: number }> = {}

const answer = (result: unknown) => Response.json({ success: true, result })
const refuse = (status: number, code = 10000) => Response.json({ success: false, errors: [{ code }] }, { status })

async function cloudflare(path: string, init?: RequestInit): Promise<Response> {
  const method = init?.method ?? 'GET'
  const leased = await db.selectFrom('team_app').select(['id', 'slug']).where('lease', 'is not', null).executeTakeFirst()
  const name = 'oh-' + leased?.id.replace('_', '-')
  if (path === '/access/service_tokens') return tokensAllowed ? answer({ id: 'token', client_id: 'bot.access', client_secret: 'bot-secret' }) : refuse(403)
  const at = path.match(/^\/workers\/scripts\/(oh-app-\w+-server)(?:(\/secrets)(?:\/(\w+))?)?$/)
  if (at) {
    const [, script, secrets, key] = at
    const server = servers.get(script!) ?? { uploads: [], keys: new Map<string, string>() }
    if (!secrets) {
      const form = init!.body as FormData
      if (broken) return refuse(400, 10021)
      server.uploads.push({ source: await (form.get('_server.js') as Blob).text(), metadata: JSON.parse(form.get('metadata') as string) })
      servers.set(script!, server)
      return answer({})
    }
    if (!servers.has(script!)) return refuse(404, 10007)
    if (method === 'DELETE') server.keys.delete(key!)
    if (method === 'PUT') {
      const { name, text } = JSON.parse(String(init!.body))
      server.keys.set(name, text)
    }
    return answer([...server.keys.keys()].map((name) => ({ name })))
  }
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
  if (path.startsWith('/d1/database') && path.endsWith('/query')) {
    const id = path.split('/')[3]!
    if (!stores.has(id)) stores.set(id, new DatabaseSync(':memory:'))
    const { sql, params }: { sql: string; params: string[] } = JSON.parse(String(init!.body))
    const statement = stores.get(id)!.prepare(sql)
    const results = sql.includes('?1') ? statement.all(Object.fromEntries(params.map((value, i) => ['?' + (i + 1), value]))) : statement.all(...params)
    return answer([{ success: true, results }])
  }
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
    if (url.pathname === '/oauth2/auth') return Response.redirect('https://app.example/callback?' + registration)
    if (url.hostname === waitingFor) return new Response('Waiting', { status: 403 })
    if (url.pathname.endsWith('/dns_records') && url.searchParams.get('name') === unavailable) return answer([{}])
    if (url.pathname.startsWith('/api/app')) {
      botCalls.push({ url: url.href, headers: new Headers(init?.headers), method: init?.method, body: init?.body })
      return new Response('{"posts":[]}', { headers: url.pathname.endsWith('/away') ? {} : { 'X-OpenHut-App': '1' } })
    }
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
  for (const store of stores.values()) store.close()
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

test('only a live owner can replace private state, directly or through an approved read, without losing later edits', async (t) => {
  const { id, git } = await as(omar).call('create_app', { name: 'Snapshot test' })
  const mine = as(omar, ['read', 'app_data', 'apps'])
  const info = () => mine.call('app_snapshot_info', { app: id })
  assert.equal(as(omar).tools.import_app_snapshot, undefined)
  assert.equal(as(omar, ['read', 'app_data']).tools.refresh_app_snapshot, undefined)
  await assert.rejects(info(), /live app/)
  const files = checkout(git)
  const commit = files.push(site('Private report'))
  const publish = (people: string[]) => as(admin).call('deploy_app', { app: id, commit, people })
  waitingFor = 'snapshot-test.' + org.base
  assert.equal((await publish([omar.email, sam.email, admin.email])).status, 'publishing')
  assert.equal((await mine.call('read_app', { app: id })).status, 'Publishing')
  await assert.rejects(publish([omar.email]), /already publishing/)
  assert.equal((await mine.call('list_apps')).apps.find((a: { id: string }) => a.id === id).status, 'Publishing')
  assert.equal((await as(sam).call('list_apps')).apps.some((a: { id: string }) => a.id === id), false)
  waitingFor = ''
  const { resumePublish } = await import('../../../src/plugins/apps/apps.ts')
  await resumePublish(id)
  await settled(id)
  const app = await row(id)
  const store = stores.get(JSON.parse(app.resources).database)!
  const state = (email = omar.email) => store.prepare('SELECT value FROM state WHERE owner = ?').get(email)?.value
  store.prepare('INSERT INTO state VALUES (?, ?)').run(sam.email, '42')
  assert.deepEqual(await info(), { revision: 'empty', bytes: 0, maxBytes: 65536 })
  const asOf = '2025-01-01T00:00:00.000Z'
  const data = { orders: 120, name: 'Fictional shop' }
  const first = { app: id, expected: 'empty', asOf, data }
  for (const caller of [admin, sam]) await assert.rejects(as(caller, ['app_data']).call('import_app_snapshot', first), /owner/)
  const put = (args: object) => mine.call('import_app_snapshot', { ...first, ...args })
  await assert.rejects(put({ asOf: 'tomorrow' }), /time zone/)
  await assert.rejects(put({ asOf: '2999-01-01T00:00:00Z' }), /future/)
  await assert.rejects(put({ data: { text: 'é'.repeat(32768) } }), /65,536/)
  await assert.rejects(put({ data: { service_token: 'private' } }), /credentials/)
  const initial = await put({})
  assert.equal(initial.lastImportedAsOf, asOf)
  assert.equal(initial.bytes, Buffer.byteLength(JSON.stringify(data)))
  assert.equal(state(), JSON.stringify(data))
  assert.equal(state(sam.email), '42')
  assert.deepEqual(await info(), initial)
  assert.doesNotMatch(JSON.stringify(initial), /Fictional/)
  await assert.rejects(put({}), /private copy changed/)
  await assert.rejects(put({ expected: initial.revision }), /already this recent/)
  await assert.rejects(put({ expected: initial.revision, asOf: '2024-12-31T23:00:00Z' }), /already this recent/)

  const bot = 'ag_ops'
  const connectionId = 'cn_snapshot1'
  await db.insertInto('connection').values({ id: connectionId, kind: 'postgres', name: 'Source', owner_id: admin.id, config: seal(JSON.stringify({ dsn: 'test' })) }).execute()
  await db.insertInto('connection_access').values({ id: 'gr_snapshot1', connection_id: connectionId, agent_id: bot, created_at: new Date() }).execute()
  const source = { app: id, expected: initial.revision, bot, connectionId, name: 'postgres_query', arguments: { sql: 'select snapshot' } }
  const refresh = (args: object = {}) => mine.call('refresh_app_snapshot', { ...source, ...args })
  const fresh = { asOf: '2025-02-01T00:00:00.000Z', data: { orders: 151 } }
  let output = JSON.stringify({ rows: [fresh], truncated: false })
  let race = false
  const execute = t.mock.method(connectionService, 'execute', async () => {
    if (race) store.prepare('UPDATE state SET value = ? WHERE owner = ?').run('{"edited":true}', omar.email)
    return { text: output, isError: false }
  })
  await assert.rejects(refresh({ bot: 'ag_secret' }), /give you access/)
  await assert.rejects(refresh({ connectionId: 'cn_other' }), /read-only/)
  await db.insertInto('tool_rule').values({ agent_id: bot, connection_id: connectionId, tool: 'query', state: 'ask', changed_by: admin.id }).execute()
  await assert.rejects(refresh(), /without asking/)
  assert.equal(execute.mock.callCount(), 0)
  await db.deleteFrom('tool_rule').where('connection_id', '=', connectionId).execute()
  const updated = await refresh()
  assert.equal(updated.lastImportedAsOf, fresh.asOf)
  assert.equal(state(), JSON.stringify(fresh.data))
  assert.equal(state(sam.email), '42')
  assert.doesNotMatch(JSON.stringify(connectionService.callsSince({ botId: bot, since: 0 })), /orders|select snapshot/)
  await assert.rejects(refresh(), /private copy changed/)
  assert.equal(execute.mock.callCount(), 1)
  output = 'private error response'
  await assert.rejects(refresh({ expected: updated.revision }), /return JSON/)
  output = JSON.stringify({ ...fresh, asOf: '2025-03-01T00:00:00Z' })
  race = true
  await assert.rejects(refresh({ expected: updated.revision }), /private copy changed/)
  assert.equal(state(), '{"edited":true}')
  assert.notEqual((await info()).revision, updated.revision)
  assert.equal((await row(id)).resources, app.resources)
  assert.equal(files.run('ls-remote', 'origin', 'main').split('\t')[0], commit)
  store.exec('UPDATE grants SET expires = 0')
  await assert.rejects(info(), /access to the live app/)
  await publish([sam.email])
  await settled(id)
  await assert.rejects(info(), /owner with access/)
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
  const waiting = await mine.call('read_app', { app: id })
  assert.equal(waiting.url, before.url)
  const listing = (await mine.call('list_apps')).apps.find((item: { id: string }) => item.id === id)
  assert.equal(listing.status, 'Publishing')
  assert.equal(listing.step, 'Waiting for the domain and sign-in')
  assert.equal(waiting.status, listing.status)
  assert.equal(waiting.step, listing.step)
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

test('an app can run its own server code, hold keys and be used by its bot, and stops when it is taken offline', async () => {
  await db.insertInto('agent').values({ id: 'ag_posts', name: 'Posts', owner_id: omar.id, shared: false, instructions: '#', model: 'sonnet', net: 122, channel_key: seal('k'.repeat(48)) }).execute()
  await db.insertInto('agent').values({ id: 'ag_other', name: 'Other', owner_id: omar.id, shared: false, instructions: '#', model: 'sonnet', net: 123, channel_key: seal('k'.repeat(48)) }).execute()
  const bot = await botTools('ag_posts')
  const run = async (name: string, args: Record<string, unknown> = {}, from = bot) => {
    const { content, isError } = await from.callTool({ name, arguments: args })
    return { text: content[0]!.text, isError: !!isError }
  }
  const source = "import { DurableObject } from 'cloudflare:workers'\nexport class App extends DurableObject { fetch() { return new Response('hi') } }"
  const send = async (files: { path: string; text: string }[]) => ({ id: (await run('publish_artifact', { title: 'Posts', files })).text.match(/art_\w+/)![0] })
  const wrong = await send([{ path: 'index.html', text: '<title>Posts</title>' }, { path: '_server.js', text: 'export const nothing = 1' }])
  assert.match((await run('request_publish', { artifact: wrong.id, ver: 1 })).text, /must export a class called App/)
  const draft = await send([{ path: 'index.html', text: '<title>Posts</title>' }, { path: '_server.js', text: source }])
  assert.equal((await run('request_publish', { artifact: draft.id, ver: 1 })).isError, false)
  const { id } = await db.selectFrom('team_app').select('id').where('artifact', '=', draft.id).executeTakeFirstOrThrow()
  const script = 'oh-' + id.replace('_', '-') + '-server'
  type Review = { server: string | null; keys: string[]; release: string; host: string }
  const review = () => as(admin).api<Review>({ path: '/api/team-apps/' + id })
  const publish = async () => {
    const { release, host } = await review()
    await as(admin).api({ method: 'POST', path: `/api/team-apps/${id}/publish`, body: { release, host, viewers: [omar.email] } })
    await settled(id)
  }

  const setKey = (who: Caller, name: string, value: string) => as(who).api({ method: 'POST', path: `/api/team-apps/${id}/server-keys`, body: { name, value } })
  await assert.rejects(setKey(sam, 'X_KEY', 'v'), /owner or an admin/)
  await assert.rejects(setKey(omar, 'x-key', 'v'), /capitals/)
  await assert.rejects(setKey(omar, 'X_KEY', 'a\nb'), /one line/)
  await setKey(omar, 'X_KEY', 'top-secret')
  assert.match(servers.get(script)!.uploads.at(-1)!.source, /Offline/, 'a key can be saved before the code is approved, and the code doesn’t run yet')
  assert.match((await run('call_app', { app: id, path: '/posts' })).text, /no live server code/)
  assert.partialDeepStrictEqual(await review(), { server: source, keys: ['X_KEY'] })

  await publish()
  const server = servers.get(script)!
  assert.equal(server.uploads.at(-1)!.source, source)
  assert.deepEqual(server.uploads.at(-1)!.metadata.exports, { App: { type: 'durable-object', storage: 'sqlite' } })
  assert.equal(server.keys.get('X_KEY'), 'top-secret')
  assert.deepEqual(Object.keys(manifest), ['/index.html'], 'the server code is never a public file')
  assert.doesNotMatch(live!.script, /top-secret|bot-secret|return new Response\('hi'\)/)
  assert.partialDeepStrictEqual(live!.metadata.bindings.at(-1), { type: 'durable_object_namespace', name: 'APP', class_name: 'App', script_name: script })
  assert.match(live!.script, /"bot":"bot.access"/)
  const { resources } = await row(id)
  assert.doesNotMatch(resources, /top-secret|bot-secret/, 'no key stays readable here')

  const listed = JSON.parse((await run('list_team_apps')).text)
  assert.partialDeepStrictEqual(listed, [{ id, keys: ['X_KEY'] }])
  assert.deepEqual(await run('call_app', { app: id, method: 'POST', path: '/posts', body: { text: 'Hello' } }), { text: '200\n{"posts":[]}', isError: false })
  const [sentCall] = botCalls.splice(0)
  assert.deepEqual([sentCall!.url, sentCall!.method, sentCall!.body], ['https://posts.internal.example.com/api/app/posts', 'POST', '{"text":"Hello"}'])
  assert.equal(sentCall!.headers.get('cf-access-client-secret'), 'bot-secret')
  assert.match((await run('call_app', { app: id, path: '/away' })).text, /turned the bot away/)
  assert.match((await run('call_app', { app: id, path: '/posts' }, await botTools('ag_other'))).text, /don’t look after that app/)
  assert.equal((await run('call_app', { app: id, path: 'https://evil.example.com' })).isError, true)

  botCalls.splice(0)
  const peek = (who: Caller, path = '/posts') => as(who).api({ path: `/api/team-apps/live-data?${new URLSearchParams({ artifact: draft.id, path })}` })
  assert.partialDeepStrictEqual(await peek(omar), { status: 200, text: '{"posts":[]}' })
  assert.deepEqual(botCalls.splice(0).map(({ url, method }) => [url, method]), [['https://posts.internal.example.com/api/app/posts', 'GET']], 'a draft only ever reads')
  await assert.rejects(peek(sam), /Only people who can open the live app/)
  await assert.rejects(peek(omar, 'https://evil.example.com'))
  await db.updateTable('team_app').set({ viewers: [omar.email, sam.email] }).where('id', '=', id).execute()
  await assert.rejects(peek(sam), /./, 'opening the live app is not enough to read it as its bot')
  assert.equal(botCalls.length, 0, 'a refused read never reaches the app')

  await run('publish_artifact', { artifact: draft.id, ver: 1, files: [{ path: 'index.html', text: '<title>Posts</title>Two' }] })
  assert.equal((await run('request_publish', { artifact: draft.id, ver: 2 })).isError, false)
  broken = true
  await assert.rejects(publish(), /couldn’t start _server.js/)
  broken = false
  await publish()
  assert.equal(server.keys.get('X_KEY'), 'top-secret', 'an update keeps the keys')
  const { release, host } = await review()
  await as(admin).api({ method: 'POST', path: `/api/team-apps/${id}/unpublish`, body: { release, host } })
  assert.match(server.uploads.at(-1)!.source, /Offline/)
  assert.equal(server.keys.size, 0, 'offline means its keys are gone too')
  assert.deepEqual((await review()).keys, [])
  assert.match((await run('call_app', { app: id, path: '/posts' })).text, /no live server code/)
  await assert.rejects(peek(omar), /no live data yet/)

  tokensAllowed = false
  const { id: second, git } = await as(omar).call('create_app', { name: 'Reminders' })
  const code = checkout(git)
  const misplaced = code.push({ 'index.html': '<h1>Hi</h1>', '_server.js': source })
  await assert.rejects(as(admin).call('deploy_app', { app: second, commit: misplaced }), /Put _server.js in dist/)
  const commit = code.push({ ...site('Reminders'), 'dist/_server.js': source })
  assert.equal((await as(admin).call('deploy_app', { app: second, commit })).status, 'live')
  await settled(second)
  assert.equal(servers.get('oh-' + second.replace('_', '-') + '-server')!.uploads.at(-1)!.source, source)
  await as(omar).api({ method: 'PATCH', path: '/api/team-apps/' + second, body: { bot: 'ag_posts' } })
  assert.match((await run('call_app', { app: second, path: '/' })).text, /reconnects Cloudflare/)
  tokensAllowed = true
  await as(admin).call('deploy_app', { app: second, commit: code.push({ 'dist/_server.js': undefined }) })
  await settled(second)
  assert.match(servers.get('oh-' + second.replace('_', '-') + '-server')!.uploads.at(-1)!.source, /Offline/, 'a version without server code stops the old one')
})

test('it says plainly when Cloudflare has no room, no Git or no connection', async () => {
  const { id, git } = await as(admin).call('create_app', { name: 'Eleventh' })
  full = true
  await assert.rejects(as(admin).call('deploy_app', { app: id, commit: checkout(git).push(site('No room')) }), /free Cloudflare account holds 10/)
  full = false
  const failure = await as(admin).call('read_app', { app: id })
  assert.equal(failure.status, 'Publish failed')
  assert.match(failure.step, /retry/)
  gitAllowed = false
  await assert.rejects(as(admin).call('create_app', { name: 'No Git' }), /reconnects Cloudflare once/)
  assert.match((await as(admin).call('read_app', { app: id })).git.problem, /reconnects Cloudflare once/)
  registration = 'error=invalid_scope'
  await assert.rejects(as(admin).call('create_app', { name: 'No Git' }), /Artifacts Read and Write on the Cloudflare OAuth client/)
  assert.match((await as(admin).call('read_app', { app: id })).git.problem, /Reconnecting won’t/)
  registration = 'error=server_error'
  await assert.rejects(as(admin).call('create_app', { name: 'No Git' }), /couldn’t check Git permissions/)
  gitAllowed = true
  await db.deleteFrom('app_hosting').execute()
  await assert.rejects(as(admin).call('create_app', { name: 'Not connected' }), /Connect Cloudflare first/)
})
