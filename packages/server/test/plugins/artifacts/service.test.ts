import { test } from 'node:test'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import Fastify from 'fastify'
import { sql } from 'kysely'
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod'
import { artifacts } from '../../../src/plugins/artifacts/index.ts'
import { artifactController, fileController, shareController, withNewTabs } from '../../../src/plugins/artifacts/routes.ts'
import { artifactService, cleanPath, kindOf, roleOf, sign, verify } from '../../../src/plugins/artifacts/service.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { listen } from '../../../src/server/platform/events.ts'
import { answerErrors } from '../../../src/server/platform/http-error.ts'
import { config } from '../../../src/server/platform/config.ts'
import { webApp } from '../../../src/server/platform/web-app.ts'
import { seal, sha } from '../../../src/server/platform/secrets.ts'
import { addPeople } from '../../server/people.ts'
import { botTools } from '../../helpers/bot-tools.ts'

await migrate()
await addPeople([
  { id: 'usr_artown', email: 'own@example.com', role: 'member', removed_at: null },
  { id: 'usr_artpal', email: 'pal@example.com', role: 'member', removed_at: null },
  { id: 'usr_artout', email: 'out@example.com', role: 'member', removed_at: null },
])
await db.insertInto('agent').values({ id: 'ag_artone', name: 'Ops', owner_id: 'usr_artown', shared: false, instructions: '#', model: 'sonnet', net: 120, channel_key: seal('k'.repeat(48)) }).execute()
await db.insertInto('agent').values({ id: 'ag_arttwo', name: 'Growth', owner_id: 'usr_artown', shared: false, instructions: '#', model: 'sonnet', net: 121, channel_key: seal('k'.repeat(48)) }).execute()
for (const who of ['own', 'pal', 'out']) await db.insertInto('session').values({ id: `ses_${`tok-${who}`}`, token_hash: sha(`tok-${who}`), account_id: `acc_${`usr_art${who}`}`, expires_at: new Date(Date.now() + 60_000) }).execute()
const as = (who: string) => ({ cookie: `openhut_session=tok-${who}` })

const app = Fastify()
answerErrors(app)
app.setValidatorCompiler(validatorCompiler)
app.setSerializerCompiler(serializerCompiler)
app.addHook('onSend', async (_req, reply) => { reply.header('x-frame-options', 'DENY') })
await app.register(artifactController, { prefix: '/api/artifacts' })
await app.register(shareController, { prefix: '/api/shared-artifacts' })
await app.register(fileController, { prefix: '/a' })
app.setNotFoundHandler(webApp)
config.appDir = mkdtempSync(join(tmpdir(), 'oh-app-'))
writeFileSync(join(config.appDir, 'index.html'), '<div id="root"></div>')
test.after(() => app.close())

const page = '<html><head><title>Order sync failures</title></head><body><script src="chart.js"></script></body></html>'

test('paths are cleaned and .. is refused', () => {
  assert.equal(cleanPath('./assets//chart.js'), 'assets/chart.js')
  assert.equal(cleanPath('/index.html'), 'index.html')
  assert.equal(cleanPath('a\\b.css'), 'a/b.css')
  assert.throws(() => cleanPath('../secrets'), /outside the artifact/)
  assert.throws(() => cleanPath('a/../../b'), /outside the artifact/)
  assert.throws(() => cleanPath('./'), /1 to 200/)
  assert.equal(kindOf('report.PDF'), 'pdf')
  assert.equal(kindOf('data.csv'), 'file')
})

test('who can see: bot users manage, named people and the team view, a link needs the token', () => {
  const base = { people: ['pal@example.com'] }
  for (const access of ['private', 'team', 'link'] as const) {
    assert.equal(roleOf({ uses: true, email: 'own@example.com', access, ...base }), 'manage')
    assert.equal(roleOf({ uses: false, email: 'Pal@example.com', access, ...base }), 'view')
    assert.equal(roleOf({ uses: false, access, holdsToken: false, ...base }), undefined)
  }
  assert.equal(roleOf({ uses: false, email: 'out@example.com', access: 'private', ...base }), undefined)
  assert.equal(roleOf({ uses: false, email: 'out@example.com', access: 'team', ...base }), 'view')
  assert.equal(roleOf({ uses: false, email: 'out@example.com', access: 'link', ...base }), 'view')
  assert.equal(roleOf({ uses: false, access: 'link', holdsToken: true, ...base }), 'view')
  assert.equal(roleOf({ uses: false, access: 'team', holdsToken: true, ...base }), undefined)
})

test('a signature expires and can\'t be moved to another artifact or changed', () => {
  const now = Date.UTC(2026, 10, 27, 10)
  const sig = sign({ id: 'art_one', now })
  assert.ok(verify({ id: 'art_one', sig, now }))
  assert.ok(verify({ id: 'art_one', sig, now: now + 12 * 3600_000 - 1 }))
  assert.ok(!verify({ id: 'art_one', sig, now: now + 13 * 3600_000 }))
  assert.ok(!verify({ id: 'art_two', sig, now }))
  const [exp, mac] = sig.split('.')
  assert.ok(!verify({ id: 'art_one', sig: `${Number(exp) + 3600}.${mac}`, now }))
  assert.ok(!verify({ id: 'art_one', sig: `${exp}.${mac![0] === 'A' ? 'B' : 'A'}${mac!.slice(1)}`, now }))
  assert.ok(!verify({ id: 'art_one', sig: 'nope', now }))
})

test('publish needs an entry, keeps to the limits, and a stale ver saves nothing', async () => {
  await assert.rejects(artifactService.publish({ botId: 'ag_artone', createdBy: 'usr_artown', files: [{ path: 'a.css', text: '' }, { path: 'b.js', text: '' }] }), /index.html, or exactly one file/)
  await assert.rejects(artifactService.publish({ botId: 'ag_artone', createdBy: 'usr_artown', files: [{ path: '../x.html', text: '' }] }), /outside/)
  await assert.rejects(artifactService.publish({ botId: 'ag_artone', createdBy: 'usr_artown', files: [{ path: 'big.bin', base64: Buffer.alloc(10 * 1024 * 1024 + 1).toString('base64') }] }), /10 MB/)
  const since = new Date()
  const made = await artifactService.publish({ botId: 'ag_artone', threadId: 'th_a', createdBy: 'usr_artown', files: [{ path: 'index.html', text: page }, { path: 'chart.js', text: 'draw()' }] })
  assert.deepEqual({ title: made.title, ver: made.ver, entry: made.entry, kind: made.kind, access: made.access }, { title: 'Order sync failures', ver: 1, entry: 'index.html', kind: 'page', access: 'private' })
  assert.deepEqual(artifactService.cards({ botId: 'ag_artone', threadId: 'th_b', since }), [])
  assert.deepEqual(artifactService.cards({ botId: 'ag_artone', threadId: 'th_a', since }), [{ type: 'data-artifact', data: { id: made.id, title: made.title, kind: 'page', access: 'private', size: Buffer.byteLength(page), ver: 1 } }])
  assert.deepEqual(artifactService.cards({ botId: 'ag_artone', threadId: 'th_a', since }), [])
  const next = await artifactService.publish({ botId: 'ag_artone', createdBy: 'usr_artown', artifact: made.id, ver: 1, files: [{ path: 'chart.js', text: 'drawMore()' }] })
  assert.equal(next.ver, 2)
  await assert.rejects(artifactService.publish({ botId: 'ag_artone', createdBy: 'usr_artown', artifact: made.id, ver: 1, files: [{ path: 'chart.js', text: 'lost' }] }), /Changed since you read it \(now v2\)/)
  assert.equal(await artifactService.read({ botId: 'ag_artone', artifact: made.id, path: 'chart.js' }), 'drawMore()')
  await assert.rejects(artifactService.publish({ botId: 'ag_artone', createdBy: 'usr_artown', artifact: made.id, remove: ['index.html'], files: [] }), /Keep index.html/)
  await assert.rejects(artifactService.publish({ botId: 'ag_arttwo', createdBy: 'usr_artown', artifact: made.id, files: [{ path: 'x.js', text: '' }] }), /no artifact/)
  assert.equal(JSON.parse(await artifactService.read({ botId: 'ag_artone', artifact: made.id })).files.length, 2)
  assert.match(await artifacts.tools.read_artifact.run({}, { bot: { id: 'ag_artone', owner_id: 'usr_artown', net: 120 }, origin: {} }) as string, new RegExp(`${made.id} · Order sync failures · ver 2 · private`))
})

test('over HTTP: the owner opens and shares, others get 404 until it is shared, and files carry the sandbox', async () => {
  const made = await artifactService.publish({ botId: 'ag_artone', createdBy: 'usr_artown', files: [{ path: 'index.html', text: page }, { path: 'chart.js', text: 'draw()' }] })
  const view = (await app.inject({ url: `/api/artifacts/${made.id}`, headers: as('own') })).json()
  assert.equal(view.canManage, true)
  assert.equal((await app.inject({ url: `/api/artifacts/${made.id}`, headers: as('out') })).statusCode, 404)
  assert.equal((await app.inject({ method: 'PATCH', url: `/api/artifacts/${made.id}`, headers: as('out'), payload: { access: 'link' } })).statusCode, 404)
  assert.deepEqual((await app.inject({ url: '/api/artifacts?agent=ag_artone', headers: as('out') })).json(), [])

  const shared = (await app.inject({ method: 'PATCH', url: `/api/artifacts/${made.id}`, headers: as('own'), payload: { add: ['Pal@example.com'] } })).json()
  assert.deepEqual(shared.people, ['pal@example.com'])
  const palView = (await app.inject({ url: `/api/artifacts/${made.id}`, headers: as('pal') })).json()
  assert.deepEqual({ canManage: palView.canManage, people: palView.people }, { canManage: false, people: [] })
  assert.equal((await app.inject({ method: 'DELETE', url: `/api/artifacts/${made.id}`, headers: as('pal') })).statusCode, 403)

  const linked = (await app.inject({ method: 'PATCH', url: `/api/artifacts/${made.id}`, headers: as('own'), payload: { access: 'link' } })).json()
  const token = linked.shareUrl.split('/').at(-1)
  const open = (await app.inject({ url: `/api/shared-artifacts/${token}` })).json()
  assert.deepEqual({ title: open.title, agentName: open.agentName, kind: open.kind }, { title: 'Order sync failures', agentName: 'Ops', kind: 'page' })
  const reset = (await app.inject({ method: 'POST', url: `/api/artifacts/${made.id}/links`, headers: as('own') })).json()
  assert.notEqual(reset.shareUrl, linked.shareUrl)
  assert.equal((await app.inject({ url: `/api/shared-artifacts/${token}` })).statusCode, 404)
  await app.inject({ method: 'PATCH', url: `/api/artifacts/${made.id}`, headers: as('own'), payload: { access: 'private' } })
  assert.equal((await app.inject({ url: `/api/shared-artifacts/${reset.shareUrl.split('/').at(-1)}` })).statusCode, 404)

  const res = await app.inject({ url: view.src })
  assert.equal(res.body, withNewTabs(page))
  assert.match(res.body, /target="_blank"/)
  assert.equal(withNewTabs(res.body), res.body)
  assert.equal(res.headers['content-security-policy'], 'sandbox allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals; frame-ancestors \'self\'')
  assert.equal(res.headers['x-content-type-options'], 'nosniff')
  assert.equal(res.headers['cache-control'], 'private, no-cache')
  assert.equal(res.headers['x-frame-options'], undefined)
  const base = view.src.replace(/index\.html$/, '')
  assert.equal((await app.inject({ url: `${base}chart.js` })).body, 'draw()')
  assert.equal((await app.inject({ url: `${base}orders/lisbon` })).body, withNewTabs(page))
  assert.equal((await app.inject({ url: `${base}missing.css` })).statusCode, 404)
  assert.equal((await app.inject({ url: `/a/${made.id}/${sign({ id: 'art_other' })}/index.html` })).statusCode, 404)

  const pdf = await artifactService.publish({ botId: 'ag_artone', createdBy: 'usr_artown', files: [{ path: 'q4.pdf', base64: Buffer.from('%PDF-1.4').toString('base64') }] })
  const pdfRes = await app.inject({ url: `/a/${pdf.id}/${sign({ id: pdf.id })}/q4.pdf` })
  assert.deepEqual([pdfRes.headers['content-type'], pdfRes.headers['content-disposition'], pdfRes.headers['content-security-policy']], ['application/pdf', 'inline', 'frame-ancestors \'self\''])
  const csv = await artifactService.publish({ botId: 'ag_artone', createdBy: 'usr_artown', files: [{ path: 'failed orders.csv', text: 'a,b' }] })
  assert.equal((await app.inject({ url: `/a/${csv.id}/${sign({ id: csv.id })}/` })).headers['content-disposition'], 'attachment; filename="failed_orders.csv"')

  assert.equal((await app.inject({ method: 'DELETE', url: `/api/artifacts/${made.id}`, headers: as('own') })).statusCode, 204)
  assert.equal((await app.inject({ url: view.src })).statusCode, 404)
})

test('sharing and deleting a page tell every open screen', async () => {
  const made = await artifactService.publish({ botId: 'ag_artone', createdBy: 'usr_artown', files: [{ path: 'index.html', text: page }] })
  const heard: string[] = []
  listen(({ name, target }) => { if (target?.id === made.id) heard.push(`${name} ${String(target.agentId)}`) })
  await app.inject({ method: 'PATCH', url: `/api/artifacts/${made.id}`, headers: as('own'), payload: { access: 'team' } })
  await app.inject({ method: 'DELETE', url: `/api/artifacts/${made.id}`, headers: as('own') })
  assert.deepEqual(heard, ['artifact.updated ag_artone', 'artifact.deleted ag_artone'])
})

test('the public /share page is the app, served without sign-in', async () => {
  const res = await app.inject({ url: '/share/some-token' })
  assert.equal(res.statusCode, 200)
  assert.equal(res.body, '<div id="root"></div>')
  assert.match(String(res.headers['content-type']), /text\/html/)
})

test('a title the bot chose stays when it republishes, and a page without one follows its <title>', async () => {
  const named = await artifactService.publish({ botId: 'ag_artone', createdBy: 'usr_artown', title: 'Weekly sync report', files: [{ path: 'index.html', text: page }] })
  const again = await artifactService.publish({ botId: 'ag_artone', createdBy: 'usr_artown', artifact: named.id, files: [{ path: 'index.html', text: page.replace('Order sync failures', 'Something else') }] })
  assert.equal(again.title, 'Weekly sync report')
  const plain = await artifactService.publish({ botId: 'ag_artone', createdBy: 'usr_artown', files: [{ path: 'index.html', text: page }] })
  const renamed = await artifactService.publish({ botId: 'ag_artone', createdBy: 'usr_artown', artifact: plain.id, files: [{ path: 'index.html', text: page.replace('Order sync failures', 'Order sync, fixed') }] })
  assert.equal(renamed.title, 'Order sync, fixed')
})

test('only an app’s page reads the live app’s data, and each script is added once', () => {
  assert.doesNotMatch(withNewTabs('<head></head>'), /live-data/)
  const page = withNewTabs('<head></head><script>fetch("/api/app/posts")</script>')
  assert.match(page, /live-data/)
  assert.equal(withNewTabs(page), page)
  assert.match(withNewTabs('<head></head>', true), /live-data/)
})

test('a folder path opens its index.html before the entry, and an odd signature is a 404, not an error', async () => {
  const site = await artifactService.publish({ botId: 'ag_artone', createdBy: 'usr_artown', files: [{ path: 'index.html', text: page }, { path: 'docs/index.html', text: 'docs' }] })
  const base = `/a/${site.id}/${sign({ id: site.id })}/`
  assert.equal((await app.inject({ url: `${base}docs` })).body, withNewTabs('docs'))
  assert.equal((await app.inject({ url: `${base}docs/` })).body, withNewTabs('docs'))
  assert.equal((await app.inject({ url: `${base}elsewhere` })).body, withNewTabs(page))
  const [exp, mac] = sign({ id: site.id }).split('.')
  assert.ok(!verify({ id: site.id, sig: `${exp}.${'é'.repeat(mac!.length)}` }))
  assert.equal((await app.inject({ url: `/a/${site.id}/${exp}.${encodeURIComponent('é'.repeat(mac!.length))}/index.html` })).statusCode, 404)
})

test('a reply that publishes two files shows a card for each', async () => {
  const since = new Date()
  const publish = (path: string) => artifactService.publish({ botId: 'ag_artone', threadId: 'th_two', createdBy: 'usr_artown', files: [{ path, text: '# Notes' }] })
  const made = [await publish('one.md'), await publish('two.md')]
  assert.deepEqual(artifactService.cards({ botId: 'ag_artone', threadId: 'th_two', since }).map((card) => card.data.id), made.map((each) => each.id))
})

test('a bot publishes a PDF of several MB, and the card waits in the app thread it came from', async () => {
  const client = await botTools('ag_artone')
  const since = new Date()
  const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(3 * 1024 * 1024, 32)]).toString('base64')
  const text = (await client.callTool({ name: 'publish_artifact', arguments: { description: 'Publish the contract', files: [{ path: 'contract.pdf', base64: pdf }], origin: { platform: 'api_server', chat_id: 'th_gw.2' } } })).content[0]!.text
  assert.match(text, /^Published "contract.pdf"/)
  assert.deepEqual(artifactService.cards({ botId: 'ag_artone', threadId: 'th_other', since }), [])
  assert.equal(artifactService.cards({ botId: 'ag_artone', threadId: 'th_gw', since })[0]?.data.kind, 'pdf')
  await client.callTool({ name: 'publish_artifact', arguments: { description: 'Publish a note', files: [{ path: 'n.md', text: '# n' }], origin: { platform: 'slack', chat_id: 'C1' } } })
  assert.deepEqual(artifactService.cards({ botId: 'ag_artone', threadId: 'C1', since }), [])
})

test('empty updates and sharing alone do not create a version', async () => {
  const client = await botTools('ag_artone')
  const made = await artifactService.publish({ botId: 'ag_artone', createdBy: 'usr_artown', files: [{ path: 'index.html', text: page }] })
  const update = (args: Record<string, unknown>) => client.callTool({ name: 'publish_artifact', arguments: { artifact: made.id, ...args } })
  assert.equal((await update({})).isError, true)
  assert.match((await update({ access: 'team' })).content[0]!.text, /Anyone on the team/)
  const view = (await app.inject({ url: `/api/artifacts/${made.id}`, headers: as('own') })).json()
  assert.equal(view.ver, 1)
  assert.equal(view.access, 'team')
})

test('each publish keeps the earlier version: its files, its title and note, for managers only', async () => {
  const one = await artifactService.publish({ botId: 'ag_artone', createdBy: 'usr_artown', files: [{ path: 'index.html', text: '<title>CRM</title>one' }, { path: 'a.css', text: 'a1' }] })
  await artifactService.publish({ botId: 'ag_artone', createdBy: 'usr_artown', artifact: one.id, note: 'New styles', files: [{ path: 'a.css', text: 'a2' }] })
  const three = await artifactService.publish({ botId: 'ag_artone', createdBy: 'usr_artown', artifact: one.id, note: 'Dropped styles', files: [{ path: 'index.html', text: '<title>CRM</title>three' }], remove: ['a.css'] })
  assert.equal(three.ver, 3)
  const view = (await app.inject({ url: `/api/artifacts/${one.id}`, headers: as('own') })).json()
  assert.deepEqual(view.versions.map((each: { ver: number; note: string }) => [each.ver, each.note]), [[3, 'Dropped styles'], [2, 'New styles'], [1, '']])
  const at = (ver: number, path: string) => app.inject({ url: view.versions.find((each: { ver: number }) => each.ver === ver).src.replace(/index\.html$/, path) })
  assert.match((await at(1, 'index.html')).body, /one/)
  assert.equal((await at(1, 'a.css')).body, 'a1')
  assert.equal((await at(2, 'a.css')).body, 'a2')
  assert.match((await at(2, 'index.html')).body, /one/)
  assert.equal((await at(3, 'a.css')).statusCode, 404)
  assert.match((await at(3, 'index.html')).body, /three/)
  assert.equal(JSON.parse(await artifactService.read({ botId: 'ag_artone', artifact: one.id, ver: 2 })).files.length, 2)
  assert.equal(await artifactService.read({ botId: 'ag_artone', artifact: one.id, ver: 1, path: 'a.css' }), 'a1')
  await assert.rejects(artifactService.read({ botId: 'ag_artone', artifact: one.id, ver: 9 }), /no version 9/)
  await app.inject({ method: 'PATCH', url: `/api/artifacts/${one.id}`, headers: as('own'), payload: { access: 'team' } })
  assert.equal((await app.inject({ url: `/api/artifacts/${one.id}`, headers: as('pal') })).json().versions, undefined)
})

test('only the last 20 versions are kept', async () => {
  const made = await artifactService.publish({ botId: 'ag_artone', createdBy: 'usr_artown', files: [{ path: 'index.html', text: 'v1' }] })
  for (let ver = 2; ver <= 22; ver++) await artifactService.publish({ botId: 'ag_artone', createdBy: 'usr_artown', artifact: made.id, files: [{ path: 'index.html', text: `v${ver}` }] })
  const kept = await db.selectFrom('artifact_version').select('ver').where('artifact_id', '=', made.id).orderBy('ver').execute()
  assert.deepEqual([kept.at(0)?.ver, kept.length], [3, 20])
  assert.equal((await db.selectFrom('artifact_file').select('from_ver').where('artifact_id', '=', made.id).execute()).length, 20)
})

test("artifact bytes live in the file store: older ones move there, and deleting or a failed publish leaves none behind", async () => {
  const blobs = async () => (await sql<{ n: number }>`select count(*)::int as n from file_blob where key like '%/ag_artone/artifacts/%'`.execute(db)).rows[0]!.n
  const before = await blobs()
  const made = await artifactService.publish({ botId: 'ag_artone', createdBy: 'usr_artown', files: [{ path: 'notes.md', text: '# Hi' }] })
  assert.equal(await blobs(), before + 1)
  await assert.rejects(artifactService.publish({ botId: 'ag_artone', createdBy: 'usr_artown', artifact: made.id, ver: 9, files: [{ path: 'notes.md', text: 'lost' }] }), /Changed since/)
  assert.equal(await blobs(), before + 1)

  await db.updateTable('artifact_file').set({ key: null, size: null, body: Buffer.from('from before') }).where('artifact_id', '=', made.id).execute()
  assert.equal(await artifactService.read({ botId: 'ag_artone', artifact: made.id, path: 'notes.md' }), 'from before')
  assert.equal(await artifactService.moveBodies(), 1)
  assert.equal(await artifactService.moveBodies(), 0)
  assert.equal(await artifactService.read({ botId: 'ag_artone', artifact: made.id, path: 'notes.md' }), 'from before')
  assert.equal((await artifactService.listForBot({ botId: 'ag_artone' })).find((each) => each.id === made.id)?.size, 11)

  const moved = await blobs()
  assert.equal((await app.inject({ method: 'DELETE', url: `/api/artifacts/${made.id}`, headers: as('own') })).statusCode, 204)
  assert.equal(await blobs(), moved - 1)
})
