import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Fastify from 'fastify'
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod'
import { sql } from 'kysely'
import type { McpScope } from '@openhut/common/team/mcp.ts'
import { agentd } from '../../../src/computers/runtime.ts'
import type { Plugin } from '../../../src/core/plugin.ts'
import { artifacts } from '../../../src/plugins/artifacts/index.ts'
import { artifactService } from '../../../src/plugins/artifacts/service.ts'
import { chat } from '../../../src/plugins/chat/index.ts'
import { botController } from '../../../src/server/bots/bot-controller.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { answerErrors } from '../../../src/server/platform/http-error.ts'
import { clearLimits } from '../../../src/server/platform/rate-limit.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { settings } from '../../../src/server/platform/settings.ts'
import { apiFor } from '../../../src/server/remote/api.ts'
import { remote } from '../../../src/server/remote/index.ts'
import { remoteTools } from '../../../src/server/remote/tools.ts'
import { uploads } from '../../../src/server/remote/uploads.ts'
import { chatFiles } from '../../../src/server/threads/chat-files.ts'
import { fakeLoop } from '../../helpers/fake-loop.ts'
import { addPeople } from '../people.ts'

const BOT = 'ag_uploads1'
const APP = 'mcp_uploads1'
const SECRET = 'words only the page has'
const owner = { id: 'usr_uploads', email: 'uploads@example.com', role: 'owner' as const }
const friend = { id: 'usr_upfrnd', email: 'upfrnd@example.com', role: 'member' as const }
mock.method(agentd, 'ps', async () => ({ states: {} }))
await migrate()
await addPeople([owner, friend])
await db.insertInto('agent').values({ id: BOT, name: 'Ops', owner_id: owner.id, instructions: '#', model: 'sonnet', net: 141, channel_key: seal('k'.repeat(48)) }).execute()
await db.insertInto('agent_access').values({ agent_id: BOT, member_id: friend.id, kind: 'use' }).execute()
await sql`insert into oauth_client (id, client_id, redirect_uris) values ('cl_uploads', 'cl_uploads', '[]')`.execute(db)
const allow = async ({ id = APP, person = owner.id, scopes = ['read', 'chat'] }: { id?: string; person?: string; scopes?: McpScope[] } = {}) => {
  await db.insertInto('mcp_app').values({ id, member_id: person, client_id: 'cl_uploads', name: 'Codex', scopes }).onConflict((oc) => oc.column('id').doUpdateSet({ scopes })).execute()
}
await allow()
await allow({ id: 'mcp_upfriend', person: friend.id })
fakeLoop(async ({ session, text }) => {
  if (text.includes('page')) await artifactService.publish({ botId: BOT, threadId: session, createdBy: owner.id, title: 'Launch list', files: [{ path: 'index.html', text: `<p>${SECRET}</p>` }] })
  return 'Done.'
})

const app = Fastify()
answerErrors(app)
app.setValidatorCompiler(validatorCompiler)
app.setSerializerCompiler(serializerCompiler)
for (const [prefix, routes] of Object.entries({ '/api/bots': botController, ...remote.routes(), ...(chat as Plugin).routes!(), ...(artifacts as Plugin).routes!() })) await app.register(routes, { prefix })
await app.listen({ port: 0, host: '127.0.0.1' })
test.after(() => app.close())
test.beforeEach(() => clearLimits('mcp-upload:'))
const origin = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`
await settings.setAddress(origin)

const access = { caller: owner, app: 'Codex', client: APP, scopes: new Set<McpScope>(['read', 'chat']) }
const tools = remoteTools({ access, api: apiFor({ app, access }), waitMs: 5000 })
const call = async (name: string, input: object) => String(await tools[name]!.run(input as never))
const lineIn = (text: string) => /^send a file \(up to 100 MB\): (curl --fail-with-body -g -T <file> '(\S+)')$/m.exec(text)!
const addressIn = (text: string) => lineIn(text)[2]!
const folder = mkdtempSync(join(tmpdir(), 'upload-'))
const send = ({ said, name, body }: { said: string; name: string; body: string | Buffer }) => {
  writeFileSync(join(folder, name), body)
  const command = lineIn(said)[1]!.replace('<file>', `'${join(folder, name)}'`)
  return new Promise<{ command: string; code: number; stdout: string }>((done) => execFile('sh', ['-c', command], (err, stdout) => done({ command, code: err ? Number(err.code) : 0, stdout })))
}
const put = async (address: string, body = 'hello') => {
  const res = await fetch(address, { method: 'PUT', body })
  return { status: res.status, text: await res.text() }
}
const kept = (name: string) => chatFiles.read({ botId: BOT, ref: { kind: 'upload', name } })
const count = async () => (await db.selectFrom('chat_file').select('name').where('agent_id', '=', BOT).execute()).length

test('a coding app hands over a 5 MB file with one short command, and no file text passes through it', async (t) => {
  const body = randomBytes(5 * 1024 * 1024)
  const said = await call('start_thread', { bot: BOT, message: 'I have a file for you' })
  const thread = /^thread: (\S+)/.exec(said)![1]!
  const { command, stdout } = await send({ said, name: 'sales 2026.csv', body })
  assert.equal(stdout, 'Saved. Give this path in your next message: ~/uploads/sales 2026.csv\n')
  assert.deepEqual(await kept('sales 2026.csv'), body)
  const message = 'Total ~/uploads/sales 2026.csv by month.'
  assert.match(await call('reply_thread', { thread, message }), /Done\.$/)

  const before = body.toString('base64').length
  t.diagnostic(`a ${body.length}-byte file: the coding app sent ${before} characters in ${Math.ceil(before / 20_000)} messages before, ${command.length + message.length} characters now (command ${command.length}, message ${message.length})`)
  assert.ok(command.length + message.length < 500)
})

test('the command takes any file name, and fails out loud when the file is refused', async () => {
  const said = await call('read_thread', { thread: BOT })
  for (const name of ['[slug].tsx', '{a,b}.txt', '50% #1?.txt']) {
    const { code, stdout } = await send({ said, name, body: name })
    assert.equal(code, 0, name)
    assert.equal(String(await kept(/uploads\/(.+)$/m.exec(stdout)![1]!)), name)
  }
  const empty = await send({ said, name: 'empty.txt', body: '' })
  assert.notEqual(empty.code, 0)
  assert.match(empty.stdout, /That file is empty\. To send a folder, pack it with tar first/)
  await db.updateTable('mcp_app').set({ scopes: ['read'] }).where('id', '=', APP).execute()
  assert.notEqual((await send({ said, name: 'late.txt', body: 'x' })).code, 0)
  await allow()
})

test('a file the bot was already told about is saved again under a new name, so its own copy stays', async () => {
  const said = await call('start_thread', { bot: BOT, message: 'I have a file for you' })
  const thread = /^thread: (\S+)/.exec(said)![1]!
  const address = addressIn(said)
  assert.match((await put(`${address}data.csv`)).text, /uploads\/data\.csv$/m)
  assert.match((await put(`${address}data.csv`)).text, /uploads\/data\.csv$/m)
  await call('reply_thread', { thread, message: 'Clean up ~/uploads/data.csv in place.' })
  assert.match((await put(`${address}data.csv`)).text, /uploads\/data-2\.csv$/m)
})

test('a slow upload that started in time is kept, unless the app lost chat meanwhile', async (t) => {
  const slow = ({ name, meanwhile }: { name: string; meanwhile: () => unknown }) => new Promise<number>((resolve, reject) => {
    const req = request(`${uploads.address({ thread: BOT, app: APP })}${name}`, { method: 'PUT', headers: { 'content-length': 4 } }, (res) => { res.resume(); resolve(res.statusCode!) })
    req.on('error', reject)
    req.write('ab')
    setTimeout(async () => { await meanwhile(); req.end('cd') }, 200)
  })
  assert.equal(await slow({ name: 'cut.txt', meanwhile: () => allow({ scopes: ['read'] }) }), 403)
  await allow()
  const now = Date.now()
  assert.equal(await slow({ name: 'slow.txt', meanwhile: () => t.mock.method(Date, 'now', () => now + 31 * 60_000) }), 200)
  assert.equal(String(await kept('slow.txt')), 'abcd')
})

test('a big file doesn’t fill the server’s memory', async (t) => {
  const peak = () => process.resourceUsage().maxRSS / 1024
  const body = randomBytes(30 << 20)
  const before = peak()
  const res = await fetch(`${uploads.address({ thread: BOT, app: APP })}big.bin`, { method: 'PUT', body })
  assert.equal(res.status, 200)
  assert.ok((await kept('big.bin'))!.equals(body))
  const added = Math.round(peak() - before)
  t.diagnostic(`saving and reading back 30 MB added ${added} MB of memory at its peak`)
  assert.ok(added < 1000)
})

test('each thread reply has the address, and one for a page the bot made, but never what is in a file', async () => {
  const said = await call('start_thread', { bot: BOT, message: 'Make the page' })
  const thread = /^thread: (\S+)/.exec(said)![1]!
  const page = /^download Launch list: (\S+)$/m.exec(said)![1]!
  assert.match(await (await fetch(page)).text(), new RegExp(SECRET))
  await put(`${addressIn(said)}notes.txt`, SECRET)
  for (const reply of [said, await call('read_thread', { thread }), await call('reply_thread', { thread, message: 'Read ~/uploads/notes.txt' })]) {
    assert.ok(addressIn(reply).startsWith(`${origin}/mcp/files/${thread}/${APP}/`))
    assert.ok(!reply.includes(SECRET))
  }
  const developer = { caller: owner, scopes: access.scopes }
  assert.doesNotMatch(String(await remoteTools({ access: developer, api: apiFor({ app, access: developer }), waitMs: 0 }).read_thread!.run({ thread } as never)), /send a file/)
})

test('an address that is old, changed or made for another thread, app or page is refused', async (t) => {
  const address = uploads.address({ thread: BOT, app: APP })
  const [sig = ''] = address.split('/').slice(-2)
  const [exp = '', mac = ''] = sig.split('.')
  assert.ok(Number(exp) * 1000 - Date.now() <= 30 * 60_000)
  const clock = t.mock.method(Date, 'now', () => new Date().getTime() - 31 * 60_000)
  const old = uploads.address({ thread: BOT, app: APP })
  clock.mock.restore()
  const page = await artifactService.publish({ botId: BOT, createdBy: owner.id, files: [{ path: 'a.md', text: 'a' }] })
  const pageSig = (await artifactService.view({ actor: owner, id: page.id })).src.split('/')[3]!
  const before = await count()
  for (const [why, wrong] of [
    ['old', old], ['later', address.replace(exp, String(Number(exp) + 60))], ['tampered', address.replace(mac, `${mac.startsWith('A') ? 'B' : 'A'}${mac.slice(1)}`)],
    ['thread', address.replace(`/${BOT}/`, '/th_other123/')], ['app', address.replace(`/${APP}/`, '/mcp_upfriend/')], ['page', address.replace(sig, pageSig)],
  ] as const) {
    const { status, text } = await put(`${wrong}a.txt`)
    assert.equal(status, 403, why)
    assert.match(text, /no longer works\. Get a new one with read_thread/)
  }
  assert.equal(await count(), before)
  assert.equal((await put(`${address}a.txt`)).status, 200)
})

test('it stops at once when the app loses chat or is removed, or its person can’t use the bot any more', async () => {
  const mine = `${uploads.address({ thread: BOT, app: APP })}b.txt`
  const theirs = `${uploads.address({ thread: BOT, app: 'mcp_upfriend' })}c.txt`
  assert.equal((await put(theirs)).status, 200)
  await db.deleteFrom('agent_access').where('member_id', '=', friend.id).execute()
  assert.equal((await put(theirs)).status, 403)
  await allow({ scopes: ['read'] })
  assert.match((await put(mine)).text, /can’t chat with bots any more/)
  await allow()
  assert.equal((await put(mine)).status, 200)
  await db.updateTable('member').set({ removed_at: new Date() }).where('id', '=', owner.id).execute()
  assert.equal((await put(mine)).status, 403)
  await db.updateTable('member').set({ removed_at: null }).where('id', '=', owner.id).execute()
  await db.deleteFrom('mcp_app').where('id', '=', APP).execute()
  assert.equal((await put(mine)).status, 403)
  await allow()
})

test('only one plain file name is taken', async () => {
  const address = uploads.address({ thread: BOT, app: APP })
  const before = await count()
  for (const name of ['', 'a%2Fb.txt', 'a/b.txt', '..%2F..%2Fetc%2Fpasswd', '%2E%2E%2Fx', 'a%5Cb.txt', 'a%0Ab.txt', 'a%00.txt', 'x'.repeat(256)]) assert.equal((await put(`${address}${name}`)).status, 400, name)
  assert.equal((await put(`${address}empty.txt`, '')).status, 400)
  assert.equal(await count(), before)
})

test('a refused or oversized file is turned away before it is read, and tries are limited', async () => {
  const address = uploads.address({ thread: BOT, app: APP })
  const announce = ({ url, length }: { url: string; length: number }) => new Promise<number>((resolve, reject) => {
    const req = request(url, { method: 'PUT', headers: { 'content-length': length } }, (res) => { resolve(res.statusCode!); req.destroy() })
    req.on('error', reject)
    req.flushHeaders()
  })
  assert.equal(await announce({ url: `${address.replace(BOT, 'th_other123')}a.bin`, length: 50 << 20 }), 403)
  assert.equal(await announce({ url: `${address}a.bin`, length: (100 << 20) + 1 }), 413)
  const tries = await Promise.all(Array.from({ length: 31 }, () => put(`${address.replace(BOT, 'th_other123')}a.bin`)))
  assert.ok(tries.some(({ status }) => status === 429))
  assert.equal(await announce({ url: `${address}a.bin`, length: 50 << 20 }), 429)
})
