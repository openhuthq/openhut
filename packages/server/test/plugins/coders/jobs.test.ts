import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { jobs } from '../../../src/plugins/computer/jobs.ts'
import { main } from '../../../src/plugins/inbox/main.ts'
import { chat } from '../../../src/plugins/chat/flush.ts'
import { threadService } from '../../../src/server/threads/thread-service.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { addPeople } from '../../server/people.ts'
import { agentd } from '../../../src/computers/runtime.ts'
import { sleep } from '../../../src/server/bots/sleep.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'

const home = mkdtempSync(join(tmpdir(), 'job-home-'))
mkdirSync(join(home, '.openhut', 'jobs'), { recursive: true })
const run = promisify(execFile)
agentd.exec = async ({ command }) => run('sh', ['-c', command], { env: { ...process.env, HOME: home, OPENHUT_GATEWAY: '' } })
  .then(({ stdout }) => ({ output: stdout, code: 0, timedOut: false }), (err: { stdout?: string; code?: number }) => ({ output: err.stdout ?? '', code: err.code ?? 1, timedOut: false }))
sleep.awake = async () => {}
const BOT = 'ag_jobrunnr'
const actor = { id: 'usr_jobowner', email: 'owner@example.com' }
mock.method(chat, 'flush', async () => {})
await migrate()
await addPeople({ id: 'usr_jobowner', email: 'owner@example.com', role: 'owner' })
await db.insertInto('agent').values({
  id: BOT, name: 'Builder', owner_id: 'usr_jobowner', instructions: '#', model: 'sonnet', net: 97, channel_key: seal('k'.repeat(48)),
}).execute()

const file = (id: string, suffix: string) => join(home, '.openhut', 'jobs', `${id}.${suffix}`)
const reports = async (id: string, thread = BOT) => (await threadService.messages(thread))
  .map(({ message }) => message)
  .filter(message => (message.metadata as { ref?: string })?.ref === `job:${id}`)
const idOf = (said: string) => /job_[a-z0-9]+/.exec(said)![0]
const exited = async (id: string) => {
  for (let i = 0; i < 100 && !existsSync(file(id, 'log.exit')); i++) await new Promise((ok) => setTimeout(ok, 50))
}

test('a failed job goes back to the originating work in Main once, even after a failed write and racing callbacks', async t => {
  const workId = 'ru_rt_build_123'
  t.mock.method(threadService, 'turnOf', async () => ({ threadId: BOT, workId, notes: [], clients: [] }))
  const id = idOf(await jobs.start({ botId: BOT, origin: {}, command: 'echo built; exit 3', description: 'Build the app' }))
  await exited(id)
  const [start] = await reports(id)
  assert.ok(start)
  assert.deepEqual(await threadService.unanswered({ threadId: BOT, botId: BOT }), [])
  t.mock.method(main, 'receive', async () => { throw new Error('database unavailable') }, { times: 1 })
  const finish = () => jobs.ended({ botId: BOT, id })
  await assert.rejects(finish(), /database unavailable/)
  assert.equal(existsSync(file(id, 'told')), false)
  await Promise.all([finish(), finish()])
  assert.equal(await finish(), true)
  assert.equal(existsSync(file(id, 'told')), true)
  const found = await reports(id)
  assert.equal(found.length, 1)
  assert.equal(found[0]!.id, start.id)
  assert.deepEqual((await threadService.unanswered({ threadId: BOT, botId: BOT })).map(e => e.id), [start.id])
  assert.equal((found[0]!.metadata as { mainWork: string }).mainWork, workId)
  assert.match(JSON.stringify(found[0]!.parts), /Build the app\) exited with code 3/)
  assert.match(JSON.stringify(found[0]!.parts), /built/)
})

test('missing or tampered routing metadata cannot strand a job or forward its output to a channel', async () => {
  const channel = await threadService.placeThread({ botId: BOT, place: { platform: 'slack', chat_id: 'other', chat_name: 'Other' } })
  for (const replacement of [null, '{', JSON.stringify({ threadId: channel, description: 'forged' })]) {
    const id = idOf(await jobs.start({ botId: BOT, origin: {}, command: 'echo sensitive', description: 'Build' }))
    await exited(id)
    if (replacement) writeFileSync(file(id, 'json'), replacement)
    else unlinkSync(file(id, 'json'))
    await jobs.ended({ botId: BOT, id })
    await jobs.ended({ botId: BOT, id })
    const found = await reports(id)
    assert.equal(found.length, 1)
    assert.match(JSON.stringify(found[0]!.parts), /lost the record/)
    assert.doesNotMatch(JSON.stringify(found[0]!.parts), /sensitive|forged/)
    assert.equal((await reports(id, channel)).length, 0)
  }
})

test('a job launched before the upgrade survives a lost process and a failure after persistence', async t => {
  const id = 'job_legacy'
  writeFileSync(file(id, 'json'), JSON.stringify({ threadId: BOT, description: 'Older command' }))
  t.mock.method(chat, 'flush', async () => { throw new Error('queue unavailable') }, { times: 1 })
  await assert.rejects(jobs.ended({ botId: BOT, id }), /queue unavailable/)
  assert.equal(await jobs.ended({ botId: BOT, id }), true)
  const found = await reports(id)
  assert.equal(found.length, 1)
  assert.match(JSON.stringify(found[0]!.parts), /stopped without an exit code/)
})

test('a job from a web task returns to Main with its original task', async () => {
  const task = await threadService.open({ botId: BOT, title: 'Build app', origin: { platform: 'app', label: 'OpenHut' } })
  const origin = { platform: 'api_server', chat_id: task }
  const id = idOf(await jobs.start({ botId: BOT, origin, command: 'true', description: 'Build' }))
  await exited(id)
  assert.equal(await jobs.ended({ botId: BOT, id }), true)
  const [answer] = await reports(id)
  assert.equal((answer!.metadata as { mainTask: string }).mainTask, task)
  assert.equal((await reports(id, task)).length, 0)

  const late = idOf(await jobs.start({ botId: BOT, origin, command: 'true', description: 'Deploy' }))
  await exited(late)
  await db.deleteFrom('thread').where('id', '=', task).execute()
  assert.equal(await jobs.ended({ botId: BOT, id: late }), true)
  assert.equal((await reports(late)).length, 1)
})

test('a channel job stays in its own channel', async () => {
  const channel = await threadService.placeThread({ botId: BOT, place: { platform: 'slack', chat_id: 'channel', chat_name: 'Private' } })
  const origin = { platform: 'api_server', chat_id: channel }
  const id = idOf(await jobs.start({ botId: BOT, origin, command: 'echo secret', description: 'Channel job' }))
  await exited(id)
  assert.equal(await jobs.ended({ botId: BOT, id }), true)
  assert.equal((await reports(id, channel)).length, 1)
  assert.equal((await reports(id)).length, 0)
})

test('a job still running is checked again later, and a thread of another bot is never woken', async () => {
  const id = idOf(await jobs.start({ botId: BOT, origin: {}, command: 'until test -e released; do sleep 0.05; done', description: 'Wait' }))
  const shown = async () => (await threadService.get({ id: BOT })).commands?.map(({ title }) => title)
  try {
    assert.equal(await jobs.ended({ botId: BOT, id }), false)
    assert.deepEqual(await shown(), ['Wait'], 'its chat shows what still runs')
  } finally {
    writeFileSync(join(home, 'released'), '')
    await exited(id)
  }
  assert.equal(await jobs.ended({ botId: BOT, id }), true)
  assert.equal(await shown(), undefined)
  const other = 'job_foreign'
  writeFileSync(file(other, 'json'), JSON.stringify({ threadId: 'th_someoneelse', description: 'Sneak' }))
  assert.equal(await jobs.ended({ botId: BOT, id: other }), true)
  assert.equal((await reports(other)).length, 0)
})

test('Stop ends a command and everything it started, and the bot is not woken for it', async () => {
  const id = idOf(await jobs.start({ botId: BOT, origin: {}, command: 'sleep 60 & sleep 60; echo no > survived', description: 'Wait for the tests' }))
  const commands = async () => (await threadService.get({ id: BOT })).commands ?? []
  assert.deepEqual((await commands()).map(({ title }) => title), ['Wait for the tests'])
  await jobs.stop({ botId: BOT, by: actor })
  assert.deepEqual(await commands(), [])
  const pid = Number(readFileSync(file(id, 'pid'), 'utf8'))
  assert.throws(() => process.kill(-pid, 0), /ESRCH/)
  assert.equal(existsSync(join(home, 'survived')), false)
  assert.equal(await jobs.ended({ botId: BOT, id }), true)
  assert.deepEqual((await threadService.unanswered({ threadId: BOT, botId: BOT })).filter(({ message }) => (message.metadata as { ref?: string }).ref === `job:${id}`), [])
  await jobs.stop({ botId: BOT, by: actor })
})

test('Stop keeps the result of a command that just finished, and never touches a process that took its number', async () => {
  const id = idOf(await jobs.start({ botId: BOT, origin: {}, command: 'echo built', description: 'Build it' }))
  await exited(id)
  const other = spawn('sleep', ['30'], { detached: true })
  try {
    writeFileSync(file(id, 'pid'), String(other.pid))
    await jobs.stop({ botId: BOT, by: actor })
    assert.match(JSON.stringify((await reports(id))[0]!.parts), /exited with code 0/)
    const cut = idOf(await jobs.start({ botId: BOT, origin: {}, command: 'sleep 30', description: 'Cut off' }))
    const own = Number(readFileSync(file(cut, 'pid'), 'utf8'))
    writeFileSync(file(cut, 'pid'), String(other.pid))
    await jobs.stop({ botId: BOT, by: actor })
    process.kill(-own, 'SIGKILL')
    assert.doesNotThrow(() => process.kill(other.pid!, 0))
    assert.equal(((await reports(cut))[0]!.metadata as { state: string }).state, 'stopped')
  } finally {
    other.kill('SIGKILL')
  }
})

test('a command stopped before it starts never runs', async (t) => {
  const start = main.receive
  t.mock.method(main, 'receive', async (event: Parameters<typeof start>[0]) => {
    const kept = await start(event)
    if (event.kind === 'start') await jobs.stop({ botId: BOT, by: actor })
    return kept
  })
  assert.match(await jobs.start({ botId: BOT, origin: {}, command: 'touch ran-anyway', description: 'Too late' }), /stopped it before it started/)
  assert.equal(existsSync(join(home, 'ran-anyway')), false)
})

test('when someone else stops a command, the bot tells the person who asked', async (t) => {
  t.mock.method(threadService, 'turnOf', async () => ({ threadId: BOT, notes: [], clients: [], personId: 'usr_ben' }))
  const id = idOf(await jobs.start({ botId: BOT, origin: {}, command: 'sleep 30', description: 'Build it' }))
  await jobs.stop({ botId: BOT, by: actor })
  const [told] = await reports(id)
  assert.match(JSON.stringify(told!.parts), /owner@example.com stopped .+Build it.+Tell the person who asked for it/)
  assert.equal((told!.metadata as { state: string }).state, 'job')
})
