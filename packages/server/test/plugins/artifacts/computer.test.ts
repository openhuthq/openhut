import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

const data = mkdtempSync(join(tmpdir(), 'artifact-computer-'))
Object.assign(process.env, { OPENHUT_FAKE_SANDBOX: '1', AGENTD_DATA: data })
delete process.env.AGENTD_SOCK
const { agentd } = await import('../../../src/computers/runtime.ts')
const { db, migrate } = await import('../../../src/server/platform/db.ts')
const { HOME_ORG } = await import('../../../src/server/platform/org-scope.ts')
const { seal } = await import('../../../src/server/platform/secrets.ts')
const { addPeople } = await import('../../server/people.ts')
const { botTools } = await import('../../helpers/bot-tools.ts')
const { artifactService } = await import('../../../src/plugins/artifacts/service.ts')
const { shell } = await import('../../../src/loop/library.ts')

const BOT = 'ag_artcomp1'
const home = join(data, 'agents', BOT, 'home')
await migrate()
await addPeople([{ id: 'usr_artcomp', email: 'comp@example.com', role: 'member', removed_at: null }])
await db.insertInto('agent').values({ id: BOT, name: 'Ops', owner_id: 'usr_artcomp', instructions: '#', model: 'sonnet', net: 130, channel_key: seal('k'.repeat(48)), awake: true }).execute()
await agentd.apply({ id: BOT, net: 130, files: { 'box.json': '{}', 'env.sh': '' }, running: true })
mkdirSync(home, { recursive: true })
after(() => rmSync(data, { recursive: true, force: true }))

agentd.exec = ({ command }) => new Promise((done) => {
  execFile('sh', ['-c', `(${command}) 2>&1`], { cwd: home }, (err, output) => done({ output, code: err ? Number(err.code) : 0, timedOut: false }))
})

const put = (files: Record<string, string | Buffer>) => {
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(dirname(join(home, path)), { recursive: true })
    writeFileSync(join(home, path), body)
  }
}
const client = await botTools(BOT)
const call = async (name: string, args: object) => {
  const { content, isError } = await client.callTool({ name, arguments: { ...args } })
  return { text: content[0]!.text, isError: !!isError }
}
const idIn = (text: string) => /\((art_\w+), ver/.exec(text)![1]!
const pathsOf = async (artifact: string) => (await artifactService.files({ botId: BOT, artifact })).files.map((file) => file.path)

test('a folder on the bot’s computer is published whole, without its hidden files or node_modules, and leaves nothing behind', async () => {
  const picture = Buffer.from([0, 10, 255, 10, 13, 0])
  put({ 'site/index.html': '<title>Site</title>', 'site/my assets/it\'s.js': 'a()\n12 b\n', 'site/empty.css': '', 'site/logo.png': picture, 'site/.env': 'KEY=1', 'site/.git/config': 'x', 'site/node_modules/a/index.js': 'x' })
  const { text } = await call('publish_artifact', { from: '~/site' })
  assert.match(text, /^Published "Site"/)
  const { files } = await artifactService.files({ botId: BOT, artifact: idIn(text) })
  assert.deepEqual(files.map((file) => file.path), ['empty.css', 'index.html', 'logo.png', 'my assets/it\'s.js'])
  assert.deepEqual(files[2]!.body, picture)
  assert.equal(String(files[3]!.body), 'a()\n12 b\n')
  assert.deepEqual(readdirSync(join(home, '.openhut')), [])
})

test('a folder replaces the whole artifact, needs the ver, and stores only what changed', async () => {
  put({ 'crm/index.html': 'one', 'crm/old.js': 'old', 'crm/same.js': 'same' })
  const artifact = idIn((await call('publish_artifact', { from: 'crm/' })).text)
  assert.match((await call('publish_artifact', { artifact, from: '~/crm' })).text, /Send the ver/)
  assert.match((await call('publish_artifact', { artifact, from: '~/crm', ver: 1 })).text, /Nothing in ~\/crm is different from ver 1/)
  rmSync(join(home, 'crm/old.js'))
  put({ 'crm/index.html': 'two' })
  assert.match((await call('publish_artifact', { artifact, from: '~/crm', ver: 1 })).text, /ver 2/)
  assert.deepEqual(await pathsOf(artifact), ['index.html', 'same.js'])
  const kept = await db.selectFrom('artifact_file').select(['path', 'from_ver']).where('artifact_id', '=', artifact).where('to_ver', 'is', null).orderBy('path').execute()
  assert.deepEqual(kept, [{ path: 'index.html', from_ver: 2 }, { path: 'same.js', from_ver: 1 }])
  put({ 'crm/index.html': 'three' })
  assert.match((await call('publish_artifact', { artifact, from: '~/crm', ver: 1 })).text, /Changed since you read it \(now v2\)/)
  rmSync(join(home, 'crm/index.html'))
  assert.match((await call('publish_artifact', { artifact, from: '~/crm', ver: 2 })).text, /Keep index\.html/)
})

test('updating by path keeps the hidden files and node_modules it never sends', async () => {
  const { id } = await artifactService.publish({ botId: BOT, createdBy: 'usr_artcomp', files: [{ path: 'index.html', text: 'one' }, { path: '.well-known/security.txt', text: 'x' }, { path: 'node_modules/lib.js', text: 'x' }, { path: 'old.js', text: 'x' }] })
  assert.match((await call('read_artifact', { artifact: id, to: '~/kept' })).text, /Hidden files and node_modules stay as they are/)
  rmSync(join(home, 'kept/old.js'))
  put({ 'kept/index.html': 'two' })
  assert.match((await call('publish_artifact', { artifact: id, from: '~/kept', ver: 1 })).text, /ver 2/)
  assert.deepEqual(await pathsOf(id), ['.well-known/security.txt', 'index.html', 'node_modules/lib.js'])
})

test('one file is published on its own, also one a person attached, and replaces only itself', async () => {
  put({ 'uploads/deck.pdf': '%PDF-1.4' })
  assert.match((await call('publish_artifact', { from: '/opt/data/home/uploads/deck.pdf' })).text, /^Published "deck\.pdf"/)
  const made = await artifactService.publish({ botId: BOT, createdBy: 'usr_artcomp', files: [{ path: 'index.html', text: 'a' }, { path: 'a.js', text: 'a' }] })
  put({ 'loose/index.html': 'b' })
  await call('publish_artifact', { artifact: made.id, from: '~/loose/index.html', ver: 1 })
  assert.deepEqual((await artifactService.files({ botId: BOT, artifact: made.id })).files.map((file) => String(file.body)), ['a', 'b'])
})

test('a link, a path outside the home or a hidden one is refused, and nothing is published', async () => {
  const outside = join(data, 'secret')
  mkdirSync(outside)
  writeFileSync(join(outside, 'index.html'), 'secret')
  put({ 'linked/index.html': 'x', '.ssh/id_rsa': 'key' })
  symlinkSync(join(outside, 'index.html'), join(home, 'linked/leak.html'))
  symlinkSync(outside, join(home, 'way-out'))
  const before = (await artifactService.listForBot({ botId: BOT })).length
  for (const [from, why] of [
    ['~/linked', /~\/linked\/leak\.html is a link/], ['~/linked/leak.html', /is a link/], ['~/way-out', /is a link/], ['~/way-out/index.html', /is a link/],
    ['~/../agents', /isn’t a file or folder you can use/], ['/etc/passwd', /isn’t a file or folder/], ['~', /isn’t a file or folder/], ['~/.ssh/id_rsa', /isn’t hidden/], ['~/site/node_modules', /isn’t a file or folder/],
    ['~/nope', /There’s no ~\/nope/], ['~/$(touch pwned)', /There’s no/],
  ] as const) {
    const { text, isError } = await call('publish_artifact', { from })
    assert.ok(isError, from)
    assert.match(text, why)
    assert.doesNotMatch(text, /secret$/)
  }
  put({ 'zip/index.html': 'x', 'zip/x': 'x', [`zip/x\n${join(outside, 'index.html')}`]: 'q', 'zip2/index.html': 'x', 'zip2/x': 'x', 'zip2/x\n.ssh/id_rsa': 'q' })
  for (const from of ['~/zip', '~/zip2']) assert.match((await call('publish_artifact', { from })).text, /A name in it has a line break/)
  assert.equal((await artifactService.listForBot({ botId: BOT })).length, before)
  assert.ok(!existsSync(join(home, 'pwned')))
  assert.match((await call('publish_artifact', { from: '~/linked', files: [{ path: 'a.md', text: 'a' }] })).text, /not both/)
})

test('odd but harmless ways to write a path work', async () => {
  put({ 't/a/index.html': 'x', '-x/index.html': 'x' })
  for (const from of ['./t/a', '~/t//a/', 't/./a', '/opt/data/home/t/a', '~/-x', '-x/index.html']) assert.match((await call('publish_artifact', { from })).text, /^Published "index\.html"/, from)
  const { id } = await artifactService.publish({ botId: BOT, createdBy: 'usr_artcomp', files: [{ path: 'index.html', text: 'dash' }] })
  await call('read_artifact', { artifact: id, to: '~/-new' })
  assert.equal(readFileSync(join(home, '-new/index.html'), 'utf8'), 'dash')
})

test('more than 200 files or 10 MB is refused before anything leaves the computer', async (t) => {
  const read = t.mock.method(agentd, 'read')
  put(Object.fromEntries(Array.from({ length: 201 }, (_, index) => [`many/${index}.txt`, 'x'])))
  assert.match((await call('publish_artifact', { from: '~/many' })).text, /at most 200 files/)
  put({ 'big/index.html': 'x', 'big/video.mp4': Buffer.alloc(10 * 1024 * 1024) })
  assert.match((await call('publish_artifact', { from: '~/big' })).text, /at most 10 MB/)
  assert.equal(read.mock.callCount(), 0)
})

test('an artifact’s files go to a new folder on the computer, never over files that are there', async () => {
  const picture = Buffer.from([0, 255, 10])
  const { id } = await artifactService.publish({ botId: BOT, createdBy: 'usr_artcomp', files: [{ path: 'index.html', text: 'secret words' }, { path: 'a b/it\'s.js', text: '$(touch pwned)' }, { path: 'empty.css', text: '' }, { path: 'logo.png', base64: picture.toString('base64') }] })
  await artifactService.publish({ botId: BOT, createdBy: 'usr_artcomp', artifact: id, files: [{ path: 'index.html', text: 'newer words' }] })
  const { text } = await call('read_artifact', { artifact: id, to: '~/work/v2' })
  assert.match(text, /^Ver 2 of art_\w+ is in ~\/work\/v2 \(files: 4\)/)
  assert.doesNotMatch(text, /words/)
  assert.equal(readFileSync(join(home, 'work/v2/index.html'), 'utf8'), 'newer words')
  assert.equal(readFileSync(join(home, 'work/v2/a b/it\'s.js'), 'utf8'), '$(touch pwned)')
  assert.equal(readFileSync(join(home, 'work/v2/empty.css'), 'utf8'), '')
  assert.deepEqual(readFileSync(join(home, 'work/v2/logo.png')), picture)
  assert.match((await call('read_artifact', { artifact: id, ver: 1, to: 'work/v2' })).text, /already has files/)
  assert.equal(readFileSync(join(home, 'work/v2/index.html'), 'utf8'), 'newer words')
  const { text: old } = await call('read_artifact', { artifact: id, ver: 1, to: 'work/v1' })
  assert.equal(readFileSync(join(home, 'work/v1/index.html'), 'utf8'), 'secret words')
  assert.match(old, /^Ver 1 of .+ from and ver 2\.$/)
  assert.match((await call('publish_artifact', { artifact: id, from: 'work/v1', ver: 2 })).text, /ver 3/)
  assert.match((await call('read_artifact', { artifact: id, to: '~/way-out/new' })).text, /is a link/)
  assert.ok(!existsSync(join(home, 'pwned')))
  assert.deepEqual(readdirSync(join(home, 'uploads')), ['deck.pdf'])
})

test('a long file is never read into the conversation, only a small one', async () => {
  const { id } = await artifactService.publish({ botId: BOT, createdBy: 'usr_artcomp', files: [{ path: 'index.html', text: 'z'.repeat(20_001) }, { path: 'small.md', text: 'small words' }, { path: 'logo.png', base64: 'AAAA' }] })
  assert.equal((await call('read_artifact', { artifact: id, path: 'small.md' })).text, 'small words')
  for (const path of ['index.html', 'logo.png']) {
    const { text } = await call('read_artifact', { artifact: id, path })
    assert.match(text, /Call read_artifact with to/)
    assert.ok(text.length < 200)
  }
})

test('changing one line of a 300 KB app takes the bot a few hundred characters, not the whole app', async (t) => {
  const page = `<title>Launch</title>\n<h1>Launch list</h1>\n${'<li>Check the pricing page</li>\n'.repeat(9700)}`
  assert.ok(page.length > 300_000)
  const next = page.replace('Launch list', 'Launch checklist')
  const made = await artifactService.publish({ botId: BOT, createdBy: 'usr_artcomp', files: [{ path: 'index.html', text: page }] })

  const whole = { artifact: made.id, ver: 1, files: [{ path: 'index.html', text: next }] }
  const before = JSON.stringify(whole).length
  assert.match((await call('publish_artifact', whole)).text, /ver 2/)
  await artifactService.publish({ botId: BOT, createdBy: 'usr_artcomp', artifact: made.id, files: [{ path: 'index.html', text: page }] })

  const fetched = { artifact: made.id, to: '~/launch' }
  const edit = { command: 'sed "s/Launch list/Launch checklist/" launch/index.html > new && mv new launch/index.html' }
  const publish = { artifact: made.id, from: '~/launch', ver: 3 }
  const { text: got } = await call('read_artifact', fetched)
  assert.equal((await shell({ org: HOME_ORG, botId: BOT, command: edit.command })).code, 0)
  const { text: put } = await call('publish_artifact', publish)
  assert.match(put, /ver 4/)
  assert.equal(String((await artifactService.files({ botId: BOT, artifact: made.id })).files[0]!.body), next)
  const written = [fetched, edit, publish].reduce((sum, args) => sum + JSON.stringify(args).length, 0)
  t.diagnostic(`one line of a ${page.length}-character app: the bot wrote ${before} characters before, ${written} now, and read ${page.length} before, ${got.length + put.length} now`)
  assert.ok(before > 300_000 && written < 500 && got.length + put.length < 500)
})
