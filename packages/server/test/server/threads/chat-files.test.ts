import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import Fastify from 'fastify'
import { sql } from 'kysely'
import { validatorCompiler } from 'fastify-type-provider-zod'
import { agentd } from '../../../src/computers/runtime.ts'
import { chatFilesToThreads } from '../../../src/db/migrations/chat-files-to-threads.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { answerErrors } from '../../../src/server/platform/http-error.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { chatFiles } from '../../../src/server/threads/chat-files.ts'
import { removal } from '../../../src/server/bots/removal.ts'
import { threadService } from '../../../src/server/threads/thread-service.ts'
import { threadController } from '../../../src/server/threads/thread-controller.ts'
import { addPeople } from '../people.ts'
import { fakeLoop } from '../../helpers/fake-loop.ts'
import { replyOf } from './reply.ts'

await migrate()
await addPeople({ id: 'usr_filesown', email: 'files@example.com', name: 'Fran', role: 'owner', removed_at: null })
await db.insertInto('agent').values([
  { id: 'ag_filesawk', name: 'Awake', owner_id: 'usr_filesown', instructions: '# Awake', model: 'sonnet', net: 41, channel_key: seal('k'.repeat(48)), awake: true },
  { id: 'ag_filesslp', name: 'Asleep', owner_id: 'usr_filesown', instructions: '# Asleep', model: 'sonnet', net: 42, channel_key: seal('k'.repeat(48)) },
]).execute()

const home = new Map<string, Buffer>()
const key = (id: string, path: string) => `${id}:${path.slice('home/'.length)}`
let hang = false
const writes = mock.method(agentd, 'write', async ({ id, path, body }: { id: string; path: string; body: Buffer | string }) => {
  if (hang) await new Promise(() => undefined)
  home.set(key(id, path), Buffer.from(body))
  return { path }
})
const reads = mock.method(agentd, 'read', async ({ id, path }: { id: string; path: string }) => home.get(key(id, path)) ?? null)
const stats = mock.method(agentd, 'stat', async ({ id, paths }: { id: string; paths: string[] }) => ({ files: paths.flatMap((path) => home.has(key(id, path)) ? [{ path, size: home.get(key(id, path))?.length ?? 0 }] : []) }))
mock.method(agentd, 'delete', async ({ id, paths }: { id: string; paths: string[] }) => ({ removed: paths.filter((path) => home.delete(key(id, path))) }))

let reply = 'Done.'
fakeLoop(() => reply)

const app = Fastify()
answerErrors(app)
app.setValidatorCompiler(validatorCompiler)
await app.register(threadController, { prefix: '/api/threads' })
test.after(() => app.close())
const as = () => ({ authorization: 'Bearer test-key' })
const upload = ({ threadId, name, body }: { threadId: string; name: string; body: Buffer }) => app.inject({
  method: 'POST', url: `/api/threads/${threadId}/files?name=${encodeURIComponent(name)}&type=text/plain`,
  headers: { ...as(), 'content-type': 'application/octet-stream' }, payload: body,
})
const view = (threadId: string, path: string) => app.inject({ method: 'GET', url: `/api/threads/${threadId}/files?path=${encodeURIComponent(path)}`, headers: as() })
const lookUp = async (threadId: string, paths: string[]) => (await app.inject({ method: 'POST', url: `/api/threads/${threadId}/files/lookups`, headers: as(), payload: { paths } })).json().data as { path: string; size: number }[]
const newThread = async (botId: string) => ({ id: await threadService.open({ botId, title: 'Files please', origin: { platform: 'app', label: 'OpenHut' } }) })
const sleepy = (awake: boolean) => db.updateTable('agent').set({ awake }).where('id', '=', 'ag_filesawk').execute()
const rows = (threadId: string) => db.selectFrom('chat_file').select(['name', 'kind', 'path', 'message_id']).where('thread_id', '=', threadId).orderBy('created_at').execute()

test('an upload answers as soon as it is saved, without touching the bot\'s computer even when that computer hangs', async () => {
  hang = true
  const before = writes.mock.callCount()
  try {
    const started = Date.now()
    const res = await upload({ threadId: 'ag_filesslp', name: 'photo.txt', body: Buffer.from('pixels') })
    assert.equal(res.statusCode, 200)
    assert.equal(res.json().path, '/opt/data/home/uploads/photo.txt')
    assert.ok(Date.now() - started < 2000)
    assert.equal(writes.mock.callCount(), before)
    assert.equal((await view('ag_filesslp', '/opt/data/home/uploads/photo.txt')).body, 'pixels')
  } finally {
    hang = false
  }
  const [row] = await db.selectFrom('chat_file').select(['thread_id', 'staged']).where('agent_id', '=', 'ag_filesslp').where('name', '=', 'photo.txt').execute()
  assert.deepEqual(row, { thread_id: 'ag_filesslp', staged: false })
})

test('uploads are copied in once each, however many copies start at once', async () => {
  for (const name of ['a.txt', 'b.txt', 'c.txt']) await upload({ threadId: 'ag_filesawk', name, body: Buffer.from(name) })
  const before = writes.mock.callCount()
  assert.deepEqual(await Promise.all([chatFiles.stage('ag_filesawk'), chatFiles.stage('ag_filesawk'), chatFiles.stage('ag_filesawk')]), [0, 0, 0])
  assert.equal(writes.mock.callCount() - before, 3)
  assert.equal(String(home.get('ag_filesawk:uploads/b.txt')), 'b.txt')
  assert.equal(await chatFiles.stage('ag_filesawk'), 0)
  assert.equal(writes.mock.callCount() - before, 3)
})

test('a copy still running at the deadline lets the tool go on and is never started a second time', async () => {
  await upload({ threadId: 'ag_filesawk', name: 'slow.bin', body: Buffer.from('slow') })
  let finish = () => {}
  writes.mock.mockImplementationOnce(async ({ id, path, body }: { id: string; path: string; body: Buffer | string }) => {
    await new Promise<void>((done) => { finish = done })
    home.set(key(id, path), Buffer.from(body))
    return { path }
  })
  const before = writes.mock.callCount()
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const first = chatFiles.stage('ag_filesawk')
    while (writes.mock.callCount() === before) await new Promise((done) => setImmediate(done))
    const second = chatFiles.stage('ag_filesawk')
    mock.timers.tick(30_000)
    assert.deepEqual(await Promise.all([first, second]), [1, 1])
  } finally {
    mock.timers.reset()
  }
  assert.equal(writes.mock.callCount() - before, 1)
  finish()
  assert.equal(await chatFiles.stage('ag_filesawk'), 0)
  assert.equal(writes.mock.callCount() - before, 1)
  assert.equal(String(home.get('ag_filesawk:uploads/slow.bin')), 'slow')
})

test('the same file attached again after a failed upload reuses its saved copy instead of making a -2', async () => {
  const thread = await newThread('ag_filesawk')
  const first = (await upload({ threadId: thread.id, name: 'retry.txt', body: Buffer.from('same') })).json()
  const again = (await upload({ threadId: thread.id, name: 'retry.txt', body: Buffer.from('same') })).json()
  assert.equal(again.name, first.name)
  const other = (await upload({ threadId: thread.id, name: 'retry.txt', body: Buffer.from('changed') })).json()
  assert.notEqual(other.name, first.name)
})

test('a reply that names files in the bot\'s home keeps a copy for that thread, which opens and sizes while the computer sleeps', async () => {
  await sleepy(true)
  const thread = await newThread('ag_filesawk')
  home.set('ag_filesawk:out/chart.png', Buffer.from('chart v1'))
  home.set('ag_filesawk:notes.md', Buffer.from('# Notes'))
  home.set('ag_filesawk:huge.bin', Buffer.alloc((100 << 20) + 1))
  reply = 'Made ~/out/chart.png, wrote `~/notes.md`, and ~/huge.bin is too big. ~/missing.txt never existed.'
  await replyOf({ threadId: thread.id, res: await app.inject({ method: 'POST', url: `/api/threads/${thread.id}/messages`, headers: as(), payload: { trigger: 'submit-message', message: { id: 'mfiles1', role: 'user', parts: [{ type: 'text', text: 'Make a chart' }] } } }) })
  const kept = (await rows(thread.id)).filter((row) => row.kind === 'file')
  assert.deepEqual(kept.map((row) => row.path).sort(), ['notes.md', 'out/chart.png'])
  await sleepy(false)
  const readsBefore = reads.mock.callCount()
  const statsBefore = stats.mock.callCount()
  assert.equal((await view(thread.id, '~/out/chart.png')).body, 'chart v1')
  assert.deepEqual(await lookUp(thread.id, ['~/out/chart.png', '/opt/data/home/notes.md', '~/elsewhere.txt']), [
    { object: 'file', name: 'chart.png', path: '~/out/chart.png', size: 8 },
    { object: 'file', name: 'notes.md', path: '/opt/data/home/notes.md', size: 7 },
  ] as never)
  const asleep = await view(thread.id, '~/elsewhere.txt')
  assert.equal(asleep.statusCode, 404)
  assert.match(asleep.json().error.message, /asleep/)
  assert.equal(reads.mock.callCount(), readsBefore)
  assert.equal(stats.mock.callCount(), statsBefore)
  reply = 'Done.'
})

test('a file rewritten and named again in a later turn gets a new copy, so the thread never shows the old bytes', async () => {
  await sleepy(true)
  const thread = await newThread('ag_filesawk')
  home.set('ag_filesawk:out/plan.md', Buffer.from('v1'))
  assert.equal((await chatFiles.keep({ botId: 'ag_filesawk', threadId: thread.id, messageId: 'msg_one', text: 'See ~/out/plan.md' })).kept, 1)
  assert.equal((await chatFiles.keep({ botId: 'ag_filesawk', threadId: thread.id, messageId: 'msg_two', text: 'Still ~/out/plan.md' })).kept, 0)
  home.set('ag_filesawk:out/plan.md', Buffer.from('v2'))
  assert.equal((await chatFiles.keep({ botId: 'ag_filesawk', threadId: thread.id, messageId: 'msg_three', text: 'Updated ~/out/plan.md' })).kept, 1)
  assert.deepEqual((await rows(thread.id)).filter((row) => row.kind === 'file').map((row) => row.message_id), ['msg_one', 'msg_three'])
  await sleepy(false)
  assert.equal((await view(thread.id, '~/out/plan.md')).body, 'v2')
  assert.equal((await chatFiles.keep({ botId: 'ag_filesawk', threadId: thread.id, messageId: 'msg_four', text: 'Asleep ~/out/plan.md' })).kept, 0)
})

test('a path a reply only talks about is missing, awake or asleep, and a file the bot has never is', async () => {
  const thread = await newThread('ag_filesawk')
  home.set('ag_filesawk:out/real.md', Buffer.from('v1'))
  const missing = async (text: string) => (await chatFiles.keep({ botId: 'ag_filesawk', threadId: thread.id, messageId: 'msg_talk', text })).missing
  await sleepy(true)
  assert.deepEqual(await missing('Put `~/.pgpass` next to `~/out/real.md`, not in ~/docs/a.txt.'), ['docs/a.txt', '.pgpass'])
  await sleepy(false)
  assert.deepEqual(await missing('Put `~/.pgpass` next to `~/out/real.md`.'), ['.pgpass'])
})

test('a message keeps showing the file as it was when it was sent, and one still being written shows the newest', async () => {
  await sleepy(true)
  const thread = await newThread('ag_filesawk')
  const open = (message: string) => app.inject({ url: `/api/threads/${thread.id}/files?path=~/shot.png&message=${message}`, headers: as() })
  const shown = async (message: string) => (await open(message)).body
  for (const [messageId, bytes] of [['msg_a', 'v1'], ['msg_c', 'v2']]) {
    home.set('ag_filesawk:shot.png', Buffer.from(bytes))
    await chatFiles.keep({ botId: 'ag_filesawk', threadId: thread.id, messageId, text: 'MEDIA:~/shot.png' })
  }
  home.set('ag_filesawk:shot.png', Buffer.from('v3'))
  assert.equal(await shown('msg_d'), 'v3')
  await sleepy(false)
  assert.deepEqual([await shown('msg_a'), await shown('msg_b'), await shown('msg_c')], ['v1', 'v1', 'v2'])
  assert.equal((await open('msg_c')).headers['cache-control'], undefined)
  await db.insertInto('message').values({ id: 'msg_c', thread_id: thread.id, body: JSON.stringify({ id: 'msg_c', role: 'assistant', parts: [] }) }).execute()
  assert.match(String((await open('msg_c')).headers['cache-control']), /immutable/)
})

test('an image shown with MEDIA: is kept before its reply is saved, and opens from another thread while the computer sleeps', async () => {
  await sleepy(true)
  const thread = await newThread('ag_filesawk')
  const other = await newThread('ag_filesawk')
  home.set('ag_filesawk:shots/after.png', Buffer.from('pixels'))
  reply = 'Here it is.\nMEDIA:/opt/data/home/shots/after.png'
  let savedFirst: boolean | undefined
  reads.mock.mockImplementationOnce(async ({ id, path }: { id: string; path: string }) => {
    savedFirst = !!await db.selectFrom('message').select('id').where('thread_id', '=', thread.id).where('body', 'like', '%after.png%').executeTakeFirst()
    return home.get(key(id, path)) ?? null
  })
  await replyOf({ threadId: thread.id, res: await app.inject({ method: 'POST', url: `/api/threads/${thread.id}/messages`, headers: as(), payload: { trigger: 'submit-message', message: { id: 'mmedia1', role: 'user', parts: [{ type: 'text', text: 'Show me' }] } } }) })
  reply = 'Done.'
  assert.equal(savedFirst, false)
  await sleepy(false)
  home.delete('ag_filesawk:shots/after.png')
  assert.equal((await view(thread.id, '/opt/data/home/shots/after.png')).body, 'pixels')
  assert.equal((await view(other.id, '/opt/data/home/shots/after.png')).body, 'pixels')
  assert.deepEqual((await lookUp(other.id, ['/opt/data/home/shots/after.png'])).map((file) => file.size), [6])
  await app.inject({ method: 'DELETE', url: `/api/threads/${thread.id}`, headers: as() })
  assert.equal((await view(other.id, '/opt/data/home/shots/after.png')).statusCode, 404)
})

test('a thread opens its own copy of a file before a newer one from another thread', async () => {
  await sleepy(true)
  const [mine, theirs] = [await newThread('ag_filesawk'), await newThread('ag_filesawk')]
  for (const [thread, text] of [[mine, 'mine'], [theirs, 'their newer one']] as const) {
    home.set('ag_filesawk:both.txt', Buffer.from(text))
    await chatFiles.keep({ botId: 'ag_filesawk', threadId: thread.id, messageId: `msg_${thread.id}`, text: '~/both.txt' })
  }
  assert.equal((await view(mine.id, '~/both.txt')).body, 'mine')
  assert.deepEqual((await lookUp(mine.id, ['~/both.txt'])).map((file) => file.size), [4])
})

test('an awake computer still serves a file no reply named', async () => {
  await sleepy(true)
  home.set('ag_filesawk:later.txt', Buffer.from('fresh'))
  assert.equal((await view('ag_filesawk', '~/later.txt')).body, 'fresh')
})

test('deleting a thread deletes its uploads and kept files, and leaves other threads\' files', async () => {
  await sleepy(true)
  const gone = await newThread('ag_filesawk')
  const stays = await newThread('ag_filesawk')
  await upload({ threadId: gone.id, name: 'gone.txt', body: Buffer.from('bye') })
  await upload({ threadId: stays.id, name: 'stays.txt', body: Buffer.from('hi') })
  home.set('ag_filesawk:report.csv', Buffer.from('a,b'))
  await chatFiles.keep({ botId: 'ag_filesawk', threadId: gone.id, messageId: 'msg_gone', text: '~/report.csv' })
  await chatFiles.stage('ag_filesawk')
  assert.equal((await rows(gone.id)).length, 2)
  assert.equal((await app.inject({ method: 'DELETE', url: `/api/threads/${gone.id}`, headers: as() })).statusCode, 200)
  assert.deepEqual(await rows(gone.id), [])
  assert.equal(home.has('ag_filesawk:uploads/gone.txt'), false)
  assert.equal(home.has('ag_filesawk:report.csv'), true)
  assert.deepEqual((await rows(stays.id)).map((row) => row.name), ['stays.txt'])
})

test('files saved before they had a thread are tied to the thread whose message names them', async () => {
  await db.insertInto('chat_file').values([
    { agent_id: 'ag_filesslp', name: 'old.png', media_type: 'image/png', body: Buffer.from('old') },
    { agent_id: 'ag_filesslp', name: 'orphan.png', media_type: 'image/png', body: Buffer.from('lost') },
  ]).execute()
  await db.insertInto('message').values({ id: 'msg_backfil', thread_id: 'ag_filesslp', body: JSON.stringify({ parts: [{ type: 'file', url: '/opt/data/home/uploads/old.png' }] }) }).execute()
  await chatFilesToThreads()
  const found = await db.selectFrom('chat_file').select(['name', 'thread_id']).where('agent_id', '=', 'ag_filesslp').where('name', 'in', ['old.png', 'orphan.png']).orderBy('name').execute()
  assert.deepEqual(found, [{ name: 'old.png', thread_id: 'ag_filesslp' }, { name: 'orphan.png', thread_id: null }])
})

test('bytes kept in chat_file move to the file store, and the chat still reads them', async () => {
  await db.insertInto('chat_file').values({ agent_id: 'ag_filesslp', thread_id: 'ag_filesslp', name: 'legacy.txt', media_type: 'text/plain', body: Buffer.from('from before') }).execute()
  assert.ok(await chatFiles.moveBodies() >= 1)
  const row = await db.selectFrom('chat_file').select(['body', 'size', 'md5']).where('agent_id', '=', 'ag_filesslp').where('name', '=', 'legacy.txt').executeTakeFirstOrThrow()
  assert.deepEqual({ body: row.body, size: row.size }, { body: null, size: 11 })
  assert.equal((await view('ag_filesslp', '/opt/data/home/uploads/legacy.txt')).body, 'from before')
  assert.equal(await chatFiles.moveBodies(), 0)
  assert.deepEqual(await chatFiles.remove({ botId: 'ag_filesslp', names: ['legacy.txt'] }), ['legacy.txt'])
  const blobs = (await sql<{ n: number }>`select count(*)::int as n from file_blob`.execute(db)).rows[0]?.n
  assert.equal(blobs, (await db.selectFrom('chat_file').select('name').execute()).length)
})

test("deleting a bot deletes its files' bytes from the store", async () => {
  await db.insertInto('agent').values({ id: 'ag_filesgon', name: 'Gone', owner_id: 'usr_filesown', instructions: '# Gone', model: 'sonnet', net: 43, channel_key: seal('k'.repeat(48)) }).execute()
  assert.equal((await upload({ threadId: 'ag_filesgon', name: 'bye.txt', body: Buffer.from('bye') })).statusCode, 200)
  const theirs = async () => (await sql<{ n: number }>`select count(*)::int as n from file_blob where starts_with(key, 'org_home/ag_filesgon/')`.execute(db)).rows[0]?.n
  assert.equal(await theirs(), 1)
  for (const leave of removal.all()) await leave('ag_filesgon')
  assert.equal(await theirs(), 0)
})

test('a truncated saved movie is repaired only from a matching original, and stays playable asleep', async () => {
  await sleepy(true)
  const botId = 'ag_filesawk'
  const { id: threadId } = await newThread(botId)
  const tail = Buffer.alloc((6 << 20) - 1, 42)
  const path = 'ag_filesawk:movie.mp4'
  const copy = { botId, threadId, messageId: 'msg_movie', text: '`~/movie.mp4`' }
  home.set(path, tail)
  assert.equal((await chatFiles.keep(copy)).kept, 1)
  home.set(path, Buffer.alloc(7 << 20))
  assert.deepEqual((await view(threadId, '~/movie.mp4')).rawPayload, tail)
  await db.insertInto('message').values({ id: 'msg_movie', thread_id: threadId, body: '{}' }).execute()
  const lasting = async () => (await chatFiles.view({ botId, threadId, inside: 'movie.mp4', messageId: 'msg_movie' }) as { lasting?: boolean }).lasting
  await sleepy(false)
  assert.equal(await lasting(), false)
  await sleepy(true)
  const film = Buffer.concat([Buffer.from('header'), tail])
  home.set(path, film)
  assert.deepEqual((await view(threadId, '~/movie.mp4')).rawPayload, film)
  assert.equal((await chatFiles.keep({ ...copy, messageId: 'msg_again' })).kept, 0)
  await sleepy(false)
  assert.equal(await lasting(), true)
  assert.deepEqual((await view(threadId, '~/movie.mp4')).rawPayload, film)
  assert.equal((await lookUp(threadId, ['~/movie.mp4']))[0]?.size, film.length)
})
