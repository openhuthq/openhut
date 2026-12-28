import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, beforeEach, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { Miniflare, convertV4MiniflareOptions } from 'miniflare'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { orgScope } from '../../../src/server/platform/org-scope.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { addPeople } from '../../server/people.ts'
import { botTools } from '../../helpers/bot-tools.ts'
import { publish, refreshCode, review } from '../../../src/plugins/apps/apps.ts'

const ARTIFACTS = `export default { async fetch(request, { ARTIFACTS }) {
  const url = new URL(request.url)
  const [, name, action] = url.pathname.split('/repos')[1]?.split('/') ?? []
  const { ref, path } = Object.fromEntries(url.searchParams)
  const ok = (result) => Response.json({ success: true, result })
  try {
    if (url.pathname.endsWith('/tokens')) {
      const { repo, scope, ttl } = await request.json()
      return ok(await (await ARTIFACTS.get(repo)).createToken(scope, ttl))
    }
    if (request.method === 'DELETE') return ok(await ARTIFACTS.delete(name))
    if (request.method === 'POST') return ok(await ARTIFACTS.create((await request.json()).name))
    if (!name) return ok((await ARTIFACTS.list({ limit: 200 })).repos.map((repo) => ({ name: repo.name, last_push_at: repo.lastPushAt })))
    const repo = await ARTIFACTS.get(name)
    if (action === 'refs') return ok({ refs: (await repo.log({ ref: 'main', limit: 1 })).map(({ hash }) => ({ name: 'refs/heads/main', hash })) })
    if (action === 'tree') return ok({ entries: (await repo.readTree((await repo.readCommit(ref)).treeHash)).map((file) => ({ ...file, path: file.name })) })
    if (action === 'file') return new Response(await repo.readFile({ ref, path }), { headers: { 'content-type': 'application/octet-stream' } })
    return ok(await repo.info())
  } catch (error) {
    return Response.json({ success: false, errors: [{ code: 10200 }] }, { status: error.code === 'NOT_FOUND' ? 404 : 500 })
  }
} }`

const real = globalThis.fetch
process.env.OPENHUT_CLOUDFLARE_CLIENT_ID = 'test'
let registered = true
const secret = 'account-test-token'
const org = { zone: 'z', account: 'a', base: 'internal.example.com', issuer: 'https://acme.cloudflareaccess.com', token: secret, expires: Date.now() + 3600_000 }
const viewers = ['maya@example.com']
const BOT = 'Ops  1 <no-reply@openhut.dev>'
const calls: string[] = []
let mf: Miniflare
let git: 'up' | 'down' | 'denied' | 'full' = 'up'
let onCall: ((call: string) => void | Response | Promise<void>) | undefined
let live = ''
let slow: Promise<void>[] = []
let worker = ''

const answer = (result: unknown) => Response.json({ success: true, result })
const cloudflare = async (path: string, init?: RequestInit) => {
  const method = init?.method ?? 'GET'
  const host = await db.selectFrom('team_app').select('slug').where('lease', 'is not', null).executeTakeFirst().then((app) => app?.slug + '.' + org.base)
  if (path.startsWith('/access/apps')) return answer(method === 'GET' && path.includes('?') ? [] : { id: 'access', aud: 'aud', domain: host, name: worker })
  if (path === '/workers/domains' && method === 'PUT') return answer({ id: 'domain' })
  if (path === '/workers/domains/domain') return answer({ hostname: host, service: worker })
  if (path === '/d1/database') return answer({ uuid: 'db' })
  if (path.endsWith('/query')) return answer([{ success: true }])
  if (path.endsWith('/subdomain')) return answer({ enabled: false, previews_enabled: false })
  if (init?.body instanceof FormData) live = await (init.body.get('index.js') as Blob).text()
  return answer([])
}

before(async () => {
  mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: ARTIFACTS, compatibilityDate: '2026-06-01', artifacts: { ARTIFACTS: { namespace: 'openhut' } } }))
  await mf.ready
  await migrate()
  await addPeople([{ id: 'usr_maya', email: 'maya@example.com', role: 'admin' }])
  await db.insertInto('agent').values({ id: 'ag_ops', name: 'Ops <1>', owner_id: 'usr_maya', shared: false, instructions: '#', model: 'sonnet', net: 120, channel_key: seal('k'.repeat(48)) }).execute()
  await db.insertInto('app_hosting').values({ id: orgScope.current(), config: seal(JSON.stringify(org)) }).execute()
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input))
    if (git === 'full' && url.pathname.endsWith('/git-receive-pack')) return new Response(null, { status: 413 })
    if (url.pathname.endsWith('/git-receive-pack')) await slow.shift()
    if (url.hostname === '127.0.0.1') return real(input, init)
    if (url.pathname === '/oauth2/auth') return Response.redirect('https://app.example/callback?' + (registered ? 'login' : 'error=invalid_scope'))
    if (url.hostname.endsWith(org.base)) return Response.redirect(org.issuer + '/login')
    assert.equal(url.hostname, 'api.cloudflare.com')
    const path = url.href.split('/accounts/a')[1] ?? ''
    if (!path.startsWith('/artifacts/')) return cloudflare(path, init)
    const call = (init?.method ?? 'GET') + ' ' + path.replace('/artifacts/namespaces/openhut', '')
    calls.push(call)
    const instead = await onCall?.(call)
    if (instead) return instead
    if (git === 'down') throw Error('down')
    if (git === 'denied') return Response.json({ success: false, errors: [{ code: 10003 }] }, { status: 403 })
    return mf.dispatchFetch(url.href, { method: init?.method, body: init?.body as string }) as unknown as Response
  }
})
after(async () => {
  globalThis.fetch = real
  await mf.dispose()
})
beforeEach(async () => {
  git = 'up'
  onCall = undefined
  slow = []
  calls.length = 0
  await db.deleteFrom('team_app').execute()
})

const page = (text: string) => [{ path: 'index.html', text }]
const row = (id: string) => db.selectFrom('team_app').selectAll().where('id', '=', id).executeTakeFirstOrThrow()
const settled = async (id: string) => {
  do await sleep(100)
  while ((await row(id)).lease)
}
const repo = async (name: string, action = '') => (await (await mf.dispatchFetch('https://x/repos/' + name + action)).json()) as { result: { remote: string } }

async function newApp(html: string) {
  const tools = await botTools('ag_ops')
  const call = async (name: string, args: Record<string, unknown>) => {
    const { content, isError } = await tools.callTool({ name, arguments: args })
    if (isError) throw Error(content[0].text)
    return content[0].text
  }
  const artifact = (await call('publish_artifact', { title: 'Refunds', files: page(html) })).match(/art_[a-z0-9]+/)![0]
  const latest = async () => JSON.parse(await call('read_artifact', { artifact })) as { ver: number; versions: { ver: number; note: string }[] }
  const save = (text: string, more: object = {}) => call('publish_artifact', { artifact, files: page(text), ...more })
  const submit = async () => call('request_publish', { artifact, ver: (await latest()).ver })
  await submit()
  const { id, slug } = await db.selectFrom('team_app').select(['id', 'slug']).where('artifact', '=', artifact).executeTakeFirstOrThrow()
  worker = 'oh-' + id.replace('_', '-')
  return {
    id, slug, artifact, save, latest,
    code: async () => (await review(id)).code,
    draft: async (text: string, note?: string) => {
      await save(text, { note })
      await submit()
    },
    approve: async () => {
      await publish('usr_maya', id, (await row(id)).release, slug + '.' + org.base, viewers)
      await settled(id)
    },
    versions: async () => (await latest()).versions,
  }
}

async function clone(name: string) {
  const { remote } = (await repo(name)).result
  const { plaintext } = ((await (await mf.dispatchFetch('https://x/tokens', { method: 'POST', body: JSON.stringify({ repo: name, scope: 'write', ttl: 600 }) })).json()) as { result: { plaintext: string } }).result
  const dir = mkdtempSync(join(tmpdir(), 'person-'))
  const run = (...args: string[]) =>
    execFileSync('git', ['-c', 'credential.helper=', '-c', 'user.name=Sam', '-c', 'user.email=sam@example.com', '-c', 'commit.gpgsign=false', '-c', 'http.extraHeader=Authorization: Bearer ' + plaintext, ...args], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  run('clone', '-q', remote, '.')
  return {
    run,
    log: () => { run('pull', '-q'); return run('log', '--format=%an <%ae> %s').split('\n') },
    page: () => { run('pull', '-q'); return run('show', 'HEAD:index.html') },
    push: (files: Record<string, string | Buffer | undefined>, message = 'By hand') => {
      run('pull', '-q')
      for (const [path, text] of Object.entries(files)) text === undefined ? rmSync(join(dir, path)) : writeFileSync(join(dir, path), text)
      run('add', '-A')
      run('commit', '-qm', message)
      run('push', '-q', 'origin', 'main')
    },
  }
}

test('each version that goes live is one commit by the bot, with a README and nothing private', async () => {
  const app = await newApp('<h1>One</h1>')
  assert.deepEqual(await app.code(), { remote: null, note: null, reconnect: false })
  assert.deepEqual(calls, [], 'a draft that was never live makes no repo')
  await app.approve()
  await app.draft('<h1>Two</h1>', 'Add a total')
  await app.approve()
  const person = await clone(app.slug)
  assert.deepEqual(person.log(), [BOT + ' Add a total', BOT + ' Refunds'])
  assert.equal(person.page(), '<h1>Two</h1>')
  assert.equal(person.run('ls-files'), 'README.md\nindex.html')
  assert.match(person.run('show', 'HEAD:README.md'), /^# Refunds\n[^@]*push to `main`[^@]*$/)
  assert.equal((await app.code()).remote, (await repo(app.slug)).result.remote)
  const { resources } = await row(app.id)
  assert.ok(!/art_v|expires=|account-test-token/.test(resources), 'no token is kept')
  calls.length = 0
  await app.approve()
  assert.deepEqual(calls, [], 'a change of access leaves Git alone')
  assert.equal(readdirSync(tmpdir()).filter((name) => name.startsWith('openhut-git-')).length, 0)
})

test('Git being down or not allowed never stops a release, and the live code lands later as one commit', async () => {
  const app = await newApp('<h1>One</h1>')
  git = 'denied'
  await app.approve()
  assert.equal((await row(app.id)).live, 1)
  assert.deepEqual(await app.code(), { remote: null, note: null, reconnect: true })
  registered = false
  assert.deepEqual(await app.code(), { remote: null, note: null, reconnect: false })
  registered = true
  git = 'down'
  await app.draft('<h1>Two</h1>', 'Second')
  await app.approve()
  await app.draft('<h1>Three</h1>', 'Third')
  await app.approve()
  await app.draft('<h1>Not live</h1>')
  await refreshCode()
  assert.match(live, /Three/)
  git = 'up'
  await refreshCode()
  const person = await clone(app.slug)
  assert.deepEqual(person.log(), [BOT + ' Third'])
  assert.equal(person.page(), '<h1>Three</h1>')
  await refreshCode()
  calls.length = 0
  await refreshCode()
  assert.deepEqual(calls, ['GET /repos?limit=200&sort=last_push_at&direction=desc'], 'a quiet team costs one call')
})

test('a push becomes the next draft, and only an admin puts it live', async () => {
  const app = await newApp('<h1>One</h1>')
  await app.approve()
  const person = await clone(app.slug)
  await refreshCode()
  person.push({ 'index.html': '<h1>By Sam</h1>' })
  await refreshCode()
  const draft = await row(app.id)
  assert.deepEqual([draft.html, draft.version, draft.live], ['<h1>By Sam</h1>', 2, 1])
  assert.deepEqual((await app.versions())[0], { ver: 2, note: 'Edited in Git' })
  await assert.rejects(app.save('<h1>Old copy</h1>', { ver: 1 }), /Changed since you read it/)
  assert.doesNotMatch(live, /By Sam/)
  await refreshCode()
  assert.equal((await row(app.id)).release, draft.release, 'one push is one draft')
  await app.approve()
  assert.match(live, /By Sam/)
  assert.deepEqual(person.log(), ['Sam <sam@example.com> By hand', BOT + ' Refunds'])
  await app.draft('<h1>By Sam, and Ops</h1>', 'Add a total')
  await app.approve()
  assert.deepEqual(person.log().slice(0, 2), [BOT + ' Add a total', 'Sam <sam@example.com> By hand'])
  for (let n = 0; n < 21; n++) await app.save('<h1>Draft ' + n + '</h1>')
  person.push({ 'README.md': 'Ours' })
  await refreshCode()
  assert.equal((await app.latest()).ver, 24, 'a change to the README is not a new version')
  person.push({ 'index.html': '<h1>Opened</h1>' })
  assert.equal((await review(app.id)).html, '<h1>Opened</h1>', 'opening the window looks at once')
})

test('an older draft never goes out over a push', async () => {
  const app = await newApp('<h1>One</h1>')
  await app.approve()
  const person = await clone(app.slug)
  await app.draft('<h1>Two</h1>')
  person.push({ 'index.html': '<h1>By Sam</h1>' })
  onCall = (call) => assert.doesNotMatch(call, /file/)
  await assert.rejects(app.approve(), /The code changed in Git, but OpenHut couldn’t read it. Try again./)
  onCall = undefined
  assert.match(live, /One/)
  await assert.rejects(app.approve(), /The code changed in Git. Reopen the app to review it./)
  assert.match(live, /One/)
  const draft = await row(app.id)
  assert.deepEqual([draft.html, draft.version, draft.live, draft.lease], ['<h1>By Sam</h1>', 3, 1, null])
  await app.draft('<h1>Four</h1>')
  onCall = (call) => {
    if (call !== 'POST /tokens') return
    onCall = undefined
    person.push({ 'index.html': '<h1>At the same moment</h1>' })
  }
  await app.approve()
  assert.match(live, /Four/)
  assert.equal(person.page(), '<h1>At the same moment</h1>')
  await refreshCode()
  assert.equal((await row(app.id)).html, '<h1>At the same moment</h1>')
  assert.equal(person.page(), '<h1>At the same moment</h1>')
})

test('a bad push is refused with a sentence, left alone in Git and read again only after the next push', async () => {
  const app = await newApp('<h1>One</h1>')
  await app.approve()
  const person = await clone(app.slug)
  const bad: [Record<string, string | Buffer | undefined>, RegExp][] = [
    [{ 'index.html': undefined, 'app.html': '<h1>One</h1>' }, /no index.html/],
    [{ 'index.html': '<h1>One</h1>', 'app.html': 'x' }, /Remove app.html/],
    [{ 'index.html': ' \n', 'app.html': undefined }, /is empty/],
    [{ 'index.html': 'a'.repeat(5 * 1024 * 1024 + 1) }, /over 5 MB/],
    [{ 'index.html': Buffer.from([60, 255, 0]) }, /plain text/],
  ]
  for (const [files, sentence] of bad) {
    person.push(files)
    await refreshCode()
    assert.match((await app.code()).note!, sentence)
  }
  assert.equal((await app.versions()).length, 1)
  calls.length = 0
  await refreshCode()
  assert.equal(calls.length, 1)
  await app.draft('<h1>Two</h1>')
  await app.approve()
  assert.match(live, /Two/)
  await refreshCode()
  assert.equal(person.log()[0], 'Sam <sam@example.com> By hand', 'the refused push stays on main')
  person.push({ 'index.html': '<h1>Fixed</h1>' })
  assert.equal((await review(app.id)).html, '<h1>Fixed</h1>')
  assert.equal((await app.code()).note, 'This draft came from Git. The code in Git was edited without version 2, which is live now. Check that this draft still has its changes.')
  await app.draft('<h1>Both</h1>')
  assert.match((await app.code()).note!, /^The code in Git was edited without version 2/)
  await app.approve()
  assert.equal((await app.code()).note, null)
  assert.equal(person.page(), '<h1>Both</h1>')
})

test('a deleted repo is made again, and a crash between two steps loses nothing', async () => {
  const app = await newApp('<h1>One</h1>')
  await app.approve()
  await mf.dispatchFetch('https://x/repos/' + app.slug, { method: 'DELETE' })
  onCall = (call) => (call.includes('/tokens') ? Response.json({ success: false, errors: [] }, { status: 500 }) : undefined)
  await refreshCode()
  onCall = undefined
  await refreshCode()
  const person = await clone(app.slug)
  assert.equal(person.page(), '<h1>One</h1>', 'even when the first push into the new repo fails')

  const before = JSON.parse((await row(app.id)).resources)
  await app.draft('<h1>Two</h1>')
  await app.approve()
  const { code } = JSON.parse((await row(app.id)).resources)
  await db.updateTable('team_app').set({ resources: JSON.stringify({ ...before, code: { ...before.code, next: [{ head: code.head, page: code.page, ver: 2 }] } }), lease: 'lock_gone', locked_until: new Date(0) }).where('id', '=', app.id).execute()
  await refreshCode()
  assert.deepEqual([(await app.versions()).length, person.log().length], [2, 2], 'our own commit is not taken for an edit')

  await app.draft('<h1>Not live</h1>')
  for (const gone of ['/refs', '/repos/']) {
    onCall = (call) => (call.includes(gone) ? Response.json({ success: false, errors: [{ code: 10200 }] }, { status: 404 }) : undefined)
    await review(app.id)
    onCall = () => undefined
    assert.equal((await review(app.id)).html, '<h1>Not live</h1>', 'a wrong answer about ' + gone + ' does not make our own commit an edit')
  }

  person.push({ 'index.html': '<h1>By Sam</h1>' })
  await app.save('<h1>By Sam</h1>', { note: 'Edited in Git' })
  await refreshCode()
  assert.deepEqual([(await app.versions()).length, (await row(app.id)).version], [4, 4], 'the version saved before the crash is used')

  person.push({ 'index.html': '<h1>Again</h1>' })
  await db.updateTable('team_app').set({ lease: 'lock_other', locked_until: new Date(Date.now() + 60_000) }).where('id', '=', app.id).execute()
  await refreshCode()
  assert.equal((await row(app.id)).version, 4, 'another run has it')
  await db.updateTable('team_app').set({ lease: null }).where('id', '=', app.id).execute()
  await Promise.all([refreshCode(), review(app.id), review(app.id)])
  assert.deepEqual([(await app.versions()).length, (await row(app.id)).html], [5, '<h1>Again</h1>'])
})

test('a push never lands on a draft people can already see', async () => {
  const app = await newApp('<h1>One</h1>')
  await app.approve()
  const person = await clone(app.slug)
  await db.updateTable('artifact').set({ access: 'team' }).where('id', '=', app.artifact).execute()
  person.push({ 'index.html': '<h1>By Sam</h1>' })
  assert.match((await app.code()).note!, /shared or gone/)
  assert.equal((await app.versions()).length, 1)
  await db.updateTable('artifact').set({ access: 'private' }).where('id', '=', app.artifact).execute()
  assert.equal((await review(app.id)).html, '<h1>By Sam</h1>')
})

test('Git that hangs holds up neither the bot nor a release', async () => {
  const app = await newApp('<h1>One</h1>')
  await app.approve()
  let answer = () => {}
  onCall = () => {
    onCall = undefined
    return new Promise((resolve) => (answer = resolve))
  }
  const stuck = review(app.id)
  while (!(await row(app.id)).lease) await sleep(10)
  await app.draft('<h1>Two</h1>')
  await publish('usr_maya', app.id, (await row(app.id)).release, app.slug + '.' + org.base, viewers)
  assert.match(live, /Two/)
  answer()
  await stuck
  await settled(app.id)
  assert.equal((await clone(app.slug)).page(), '<h1>Two</h1>')
})

test('a push Cloudflare refuses is tried again after a longer and longer pause, or when the window opens', async () => {
  const app = await newApp('<h1>One</h1>')
  git = 'full'
  await app.approve()
  const pushed = async (minutes: number) => {
    const { resources } = await row(app.id)
    const { code, ...rest } = JSON.parse(resources)
    await db.updateTable('team_app').set({ resources: JSON.stringify({ ...rest, code: { ...code, tried: Date.now() - minutes * 60_000 } }) }).where('id', '=', app.id).execute()
    calls.length = 0
    await refreshCode()
    return calls.length > 1
  }
  assert.deepEqual([await pushed(1), await pushed(5), await pushed(5), await pushed(10)], [false, true, false, true])
  assert.equal((await app.code()).note, 'Version 1 isn’t in Git yet. OpenHut will try again.')
  git = 'up'
  assert.equal((await app.code()).note, null)
  assert.equal((await clone(app.slug)).page(), '<h1>One</h1>')
})

test('our own slow push is never taken for a person\'s edit, even after the next release', async () => {
  const app = await newApp('<h1>One</h1>')
  await app.approve()
  const arrive: (() => void)[] = []
  const release = async (html: string) => {
    slow.push(new Promise((resolve) => arrive.push(resolve)))
    await app.draft(html)
    await publish('usr_maya', app.id, (await row(app.id)).release, app.slug + '.' + org.base, viewers)
    while (slow.length) await sleep(20)
  }
  await release('<h1>Two</h1>')
  await release('<h1>Three</h1>')
  arrive[0]!()
  await sleep(300)
  arrive[1]!()
  await settled(app.id)
  await refreshCode()
  await settled(app.id)
  assert.equal((await app.versions()).length, 3)
  assert.equal((await clone(app.slug)).page(), '<h1>Three</h1>')
})
