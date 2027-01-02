import { test } from 'node:test'
import assert from 'node:assert/strict'
import { joinWakes } from '@openhut/common/threads/reply.ts'
import { execFile } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { Work } from '@openhut/common/threads/thread.ts'
import { appCall } from '../../../src/plugins/coders/adapter.ts'
import { adapters } from '../../../src/plugins/coders/adapters.ts'
import { folder, named, runOf, runs } from '../../../src/plugins/coders/run.ts'
import { delegations } from '../../../src/plugins/delegations/service.ts'
import { chatIn, fakeLoop } from '../../helpers/fake-loop.ts'
import { chat } from '../../../src/plugins/chat/flush.ts'
import { connectionService } from '../../../src/plugins/connections/connection-service.ts'
import { inbox } from '../../../src/plugins/inbox/inbox.ts'
import { routineService } from '../../../src/plugins/inbox/routines.ts'
import { delegate } from '../../../src/plugins/delegate/index.ts'
import { agentd } from '../../../src/computers/runtime.ts'
import { sleep } from '../../../src/server/bots/sleep.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { threadService } from '../../../src/server/threads/thread-service.ts'
import { addPeople } from '../../server/people.ts'

const home = mkdtempSync(join(tmpdir(), 'coder-home-'))
mkdirSync(join(home, '.local', 'bin'), { recursive: true })
writeFileSync(join(home, '.local', 'bin', 'claude'), '#!/bin/sh\n')
chmodSync(join(home, '.local', 'bin', 'claude'), 0o755)
const fake = join(home, 'fake-claude.mjs')
writeFileSync(fake, `
import { readFileSync } from 'node:fs'
const mode = readFileSync(process.env.HOME + '/mode', 'utf8').trim()
const session = process.argv[2]
let n = 0
const say = (event) => console.log(JSON.stringify(event))
const tool = (name, input) => say({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'tu' + (n++), name, input }] } })
say({ type: 'system', subtype: 'init', session_id: 'ses_1' })
if (mode === 'big') for (let i = 0; i < 400; i++) { say({ type: 'user', message: { content: [{ type: 'tool_result', content: 'x'.repeat(12_000) }] } }); tool('Read', { file_path: '/app/src/f' + i + '.ts' }) }
if (!session) tool('TodoWrite', { todos: [{ content: 'Find the button', status: 'completed' }, { content: 'Fix it', status: 'in_progress' }] })
if (mode === 'crash' && !session || mode === 'always') process.exit(1)
if (mode === 'killed' && !session) { say({ type: 'assistant', message: { content: [{ type: 'text', text: 'y'.repeat(2000) }] } }); process.exit(1) }
if (mode === 'hang') { (await import('node:fs')).writeFileSync(process.env.HOME + '/coder.pid', String(process.pid)); setInterval(() => {}, 1000) }
if (mode === 'silent') { (await import('node:fs')).writeFileSync(process.env.HOME + '/coder.pid', String(process.pid)); await new Promise(() => setInterval(() => {}, 1000)) }
if (mode === 'writer') { console.log('Error: thread/resume: thread/resume failed: thread 01a2 already has an active writer (code -32600)'); process.exit(1) }
if (mode === 'binary') say({ type: 'assistant', message: { content: [{ type: 'text', text: 'Read' + String.fromCharCode(0) + ' the file ' + String.fromCharCode(0xd83d) }] } })
if (mode === 'refused') { say({ type: 'result', subtype: 'error', is_error: true, result: 'No access to the repository.' }); process.exit(1) }
if (mode === 'broken') { console.log('Error: claude native binary not installed.'); process.exit(1) }
if (mode === 'later') { say({ type: 'result', subtype: 'success', is_error: false, result: 'Waiting on the background job.' }); await new Promise((r) => setTimeout(r, 400)); tool('Write', { file_path: '/app/step-2.md', content: 'two' }) }
tool('Edit', { file_path: '/app/button.tsx', old_string: 'a', new_string: 'b\\nc' })
const text = session ? 'Picked up and fixed it.' : 'Fixed the button.'
say({ type: 'assistant', message: { content: [{ type: 'text', text }] } })
say({ type: 'result', subtype: 'success', is_error: false, result: text })
`)
const run = promisify(execFile)
agentd.exec = async ({ command }) => run('sh', ['-c', command], { env: { ...process.env, HOME: home }, maxBuffer: 1 << 20 })
  .then(({ stdout }) => ({ output: stdout.slice(-60_000), code: 0, timedOut: false }), (err: { stdout?: string; code?: number }) => ({ output: err.stdout ?? '', code: err.code ?? 1, timedOut: false }))
sleep.awake = async () => {}
adapters.claude.line = ({ session, resume }) => `node ${fake} "${resume ? session : ''}"`
const PARENT = 'ag_coderrun'
const woken: string[] = []
fakeLoop(async ({ session, text }) => {
  if (text.includes('Check access quietly') || chatIn(session) === PARENT && (text.endsWith('Check my repo permissions') || text.includes('Nightly permissions'))) {
    const outcome = await delegate.tools.delegate.run({ to: 'claude', brief: 'Check access', title: 'Repo access', cwd: home },
      { bot: { id: PARENT, owner_id: 'usr_coderown', net: 97 }, origin: { platform: 'api_server', chat_id: session } })
    if (text.includes('quietly')) return ''
    return String(outcome).includes("didn't start") ? 'The worker could not start.' : 'Checking your repository access.'
  }
  const again = chatIn(session) === PARENT && text.match(/Carry on with (th_\w+)/)?.[1]
  if (again) {
    await delegate.tools.delegate.run({ id: again, message: 'Check the second repo too' }, { bot: { id: PARENT, owner_id: 'usr_coderown', net: 97 }, origin: { platform: 'api_server', chat_id: session } })
    if (text.endsWith('and rewrite the docs')) await delegate.tools.delegate.run({ to: 'claude', brief: 'Rewrite the docs', title: 'Docs', cwd: home }, { bot: { id: PARENT, owner_id: 'usr_coderown', net: 97 }, origin: { platform: 'api_server', chat_id: session } })
    return 'Sent it on.'
  }
  if (chatIn(session) === PARENT) woken.push(text)
  return 'Reviewed the worker report.'
})

await migrate()
await addPeople({ id: 'usr_coderown', email: 'coderown@example.com', role: 'owner', removed_at: null })
await db.insertInto('agent').values({ id: PARENT, name: 'Builder', owner_id: 'usr_coderown', instructions: '#', model: 'sonnet', net: 97, channel_key: seal('k'.repeat(48)), coders: ['claude'] }).execute()

const start = async (mode: string, brief = 'Fix the button', parentId = PARENT) => {
  writeFileSync(join(home, 'mode'), mode)
  const said = await delegations.run({ botId: PARENT, parentId, coder: 'claude', brief, title: brief, cwd: home, flags: [] })
  return { said, id: said.match(/(th_\w+)/)![1]! }
}
const row = async (id: string) => (await runOf({ threadId: id }))!
const thread = (id: string) => threadService.get({ id })
const replies = async (id: string) => (await thread(id)).messages.filter((message) => message.role === 'assistant')
const textOf = (message: { parts: { type: string; text?: unknown }[] }) => message.parts.flatMap((part) => part.type === 'text' ? [String(part.text)] : []).at(-1)
const workOf = (message: { parts: { type: string; data?: unknown }[] }) => message.parts.find((part) => part.type === 'data-work')?.data as Work | undefined
async function settle(id: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    await runs.round()
    if ((await row(id)).status !== 'working') return
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  assert.fail('the run never finished')
}

test('a run is a thread: the tool returns at once, the reply follows the run to the end, and the bot is woken with the result', async () => {
  woken.length = 0
  const before = new Date(Date.now() - 1000)
  const { said, id } = await start('ok')
  await assert.rejects(runs.start({ botId: PARENT, parentId: id, coder: 'claude', title: 'Nested', cwd: home, flags: [] }), /cannot start another worker/)
  const sibling = await runs.start({ botId: PARENT, parentId: PARENT, coder: 'claude', title: 'Sibling', cwd: home, flags: [] })
  await db.updateTable('delegation').set({ status: 'working' }).where('thread_id', '=', sibling).execute()
  assert.match(await delegations.carryOn({ botId: PARENT, parentId: PARENT, coder: 'claude', brief: 'Which one?' }) ?? '', /Several workers/)
  await db.deleteFrom('delegation').where('thread_id', '=', sibling).execute()
  await db.deleteFrom('thread').where('id', '=', sibling).execute()
  assert.match(said, /working in thread th_\w+/)
  assert.deepEqual(await delegations.startedSince({ parentIds: [PARENT], since: before }).then((part) => part?.data.find((each) => each.id === id)), { id, coder: 'claude', title: 'Fix the button' }, 'the reply that started it carries its card')
  assert.equal(await delegations.startedSince({ parentIds: [PARENT], since: new Date(Date.now() + 60_000) }), undefined, 'a later reply carries no card for it')
  assert.equal((await row(id)).status, 'working')
  assert.equal((await thread(id)).progress?.state, 'working', 'the tracker shows it working before Claude Code does anything')
  await settle(id)
  assert.equal((await row(id)).status, 'done')
  const view = await thread(id)
  assert.equal(view.progress?.state, 'done')
  assert.deepEqual(view.progress?.steps, [{ text: 'Find the button', done: true }, { text: 'Fix it', done: false }], 'its plan is the thread\'s steps')
  assert.deepEqual(view.messages.map((message) => message.role), ['user', 'assistant'], 'the brief, then one reply')
  const [reply] = await replies(id)
  assert.equal(textOf(reply!), 'Fixed the button.')
  assert.deepEqual(workOf(reply!)?.calls.map((call) => [call.label, call.status]), [['Plan 1/2 · Fix it', 'done'], ['Edit a file', 'done']])
  assert.equal((reply!.metadata as { coder?: string }).coder, 'claude')
  assert.equal(woken.length, 1)
  assert.match(woken[0]!, /Claude Code in thread th_\w+.*Fix the button.*done\..*Fixed the button\..*Read the diff/s)
  await runs.round()
  assert.equal(woken.length, 1, 'a finished run is never followed or announced again')
  assert.deepEqual((await delegations.list({ actor: { id: 'usr_coderown', email: 'coderown@example.com', role: 'owner' } as never, parentId: PARENT })).find((each) => each.id === id)?.to, 'claude')
  assert.ok(!(await threadService.list({ actor: { id: 'usr_coderown', email: 'coderown@example.com', role: 'owner' } as never })).some((each) => each.id === id), 'a run shows in the thread that asked, not in the thread list')
})

test('scheduled delegation stays open until Main reviews the worker and records the outcome', async () => {
  writeFileSync(join(home, 'mode'), 'ok')
  const actor = { id: 'usr_coderown', email: 'coderown@example.com', role: 'owner' as const }
  const id = 'rt_codework'
  await db.insertInto('routine').values({ id, name: 'Nightly permissions', agent_id: PARENT, plan: 'Check access.',
    cron: '0 * * * *', next_run_at: new Date(Date.now() - 1000), origin: JSON.stringify({ platform: 'api_server', chat_id: PARENT }) }).execute()
  const last = async () => (await routineService.list({ actor, botId: PARENT })).find(item => item.id === id)?.last
  await routineService.tick(new Date())
  const initial = (await replies(PARENT)).at(-1)!
  const parent = (initial.metadata as { taskId: string }).taskId
  const worker = await db.selectFrom('delegation').select('thread_id').where('parent_id', '=', parent).executeTakeFirstOrThrow()
  assert.equal((await last())?.status, 'open')
  await settle(worker.thread_id)
  const reviewed = (await replies(PARENT)).at(-1)!
  assert.equal(textOf(reviewed), 'Reviewed the worker report.')
  assert.equal((reviewed.metadata as { taskId: string }).taskId, parent)
  assert.equal((await last())?.text, textOf(reviewed))
  assert.equal((await threadService.history(parent)).answer, textOf(reviewed))
  assert.deepEqual((await thread(parent)).messages, [])
  await routineService.cancel({ botId: PARENT, id, reason: 'Finished' })
})

test('a turn that only hands work out is not a failed one, and what the work led to joins it', async () => {
  writeFileSync(join(home, 'mode'), 'ok')
  await inbox.receive({ botId: PARENT, where: PARENT, said: [{ author: 'coderown@example.com', ref: 'quiet', at: new Date(), text: 'Check access quietly' }] })
  const reply = (await replies(PARENT)).at(-1)!
  const { failed, silent, taskId } = reply.metadata as { failed?: boolean; silent?: boolean; taskId: string }
  assert.deepEqual([textOf(reply), failed, silent], [undefined, undefined, undefined])
  const [run] = reply.parts.find(({ type }) => type === 'data-runs')!.data as { id: string }[]
  await settle(run!.id)
  const answer = (await replies(PARENT)).at(-1)!
  assert.equal((answer.metadata as { mainWork: string }).mainWork, taskId)
  const [joined, ...rest] = joinWakes({ rows: [{ message: reply }, { message: answer }], lead: PARENT })
  assert.deepEqual([rest.length, joined!.message.id], [0, answer.id])

  writeFileSync(join(home, 'mode'), 'hang')
  const slackId = await threadService.open({ botId: PARENT, key: 'slack:C1:2.1', title: 'Access', origin: { platform: 'slack', label: 'Slack' }, place: { platform: 'slack', chat_id: 'C1', thread_id: '2.1', chat_name: '#paint' } })
  await assert.rejects(inbox.receive({ botId: PARENT, where: slackId, said: [{ author: 'coderown@example.com', ref: 'quiet-slack', at: new Date(), text: 'Check access quietly' }] }), /Can't post in #paint/, 'the reply goes out to Slack')
  const posted = (await replies(slackId))[0]!
  assert.deepEqual([textOf(posted), (posted.metadata as { failed?: boolean }).failed], ['Working on it.', undefined], 'Slack shows no row for the work, so it gets words')
  await delegations.stopRuns({ actor: { id: 'usr_coderown', email: 'coderown@example.com', role: 'owner' }, id: slackId }).catch(() => undefined)
})

test('the reply that sends a run more work shows its card again', async () => {
  writeFileSync(join(home, 'mode'), 'ok')
  const ask = (ref: string, text: string) => inbox.receive({ botId: PARENT, where: PARENT, said: [{ author: 'coderown@example.com', ref, at: new Date(), text }] })
  const cards = async () => (await replies(PARENT)).flatMap((message) => message.parts.flatMap((part) => part.type === 'data-runs' ? [{ run: (part.data as { id: string }[])[0]!.id, task: (message.metadata as { taskId?: string }).taskId }] : []))
  await ask('more-first', 'Check my repo permissions')
  const first = (await cards()).at(-1)!
  await settle(first.run)
  const before = (await cards()).length
  await ask('more-second', `Carry on with ${first.run}`)
  assert.deepEqual((await cards()).slice(before), [first], 'on the same run and the same task')
  await settle(first.run)
  await ask('more-third', `Carry on with ${first.run} and rewrite the docs`)
  const part = (await replies(PARENT)).at(-1)!.parts.find(({ type }) => type === 'data-runs')?.data as { id: string }[]
  assert.deepEqual([part.length, part[0]!.id], [2, first.run], 'new work in the same reply is a run of its own, and both show')
  await settle(first.run)
  await settle(part[1]!.id)
})

test('a task reports a failed tool to Main even if the worker never wrote a final answer', async () => {
  woken.length = 0
  writeFileSync(join(home, 'mode'), 'refused')
  await inbox.receive({ botId: PARENT, where: PARENT, said: [{ author: 'coderown@example.com', ref: 'permissions', at: new Date(), text: 'Check my repo permissions' }] })
  const initial = (await replies(PARENT)).at(-1)!
  const parentId = (initial.metadata as { taskId: string }).taskId
  const card = initial.parts.find(part => part.type === 'data-runs')?.data as { id: string }[]
  assert.equal(card?.length, 1)
  const id = card[0]!.id
  assert.equal((await row(id)).parent_id, parentId)
  await settle(id)
  assert.equal((await row(id)).status, 'failed')
  assert.equal(woken.length, 1)
  assert.match(woken[0]!, /No access to the repository/)
  assert.equal((await replies(parentId)).length, 0, 'no synthetic reply or separate review in the task')
  const [reply] = (await replies(PARENT)).slice(-1)
  assert.equal(textOf(reply!), 'Reviewed the worker report.')
  assert.equal((reply!.metadata as { mainWork: string }).mainWork, parentId)
})

test('a private follow-up keeps its review in Main and cannot become the public task answer', async () => {
  const taskId = await threadService.open({ botId: PARENT, title: 'Draft', origin: { platform: 'app', label: 'OpenHut' } })
  writeFileSync(join(home, 'mode'), 'ok')
  await inbox.receive({ botId: PARENT, where: PARENT, said: [{ author: 'coderown@example.com', ref: 'private', at: new Date(),
    text: 'Check my repo permissions', meta: { taskId } }] })
  const run = await db.selectFrom('delegation').select('thread_id').where('parent_id', '=', taskId).executeTakeFirstOrThrow()
  await settle(run.thread_id)
  const review = (await replies(PARENT)).at(-1)!
  assert.equal((review.metadata as { privateDraft: boolean }).privateDraft, true)
  assert.equal((await threadService.history(taskId)).answer, undefined)
})

test('a late ping cannot read the previous log during a new launch', async t => {
  const { id } = await start('ok')
  await settle(id)
  const awake = sleep.awake
  let checked = false
  t.mock.method(sleep, 'awake', async (botId: string, threadId?: string) => {
    if (threadId !== id) return awake(botId, threadId)
    await runs.ping({ botId: PARENT, threadId: id })
    checked = true
    assert.equal((await row(id)).status, 'working')
  })
  await delegations.steer({ botId: PARENT, id, message: 'Check once more.' })
  await settle(id)
  assert.ok(checked)
  assert.equal(textOf((await replies(id)).at(-1)!), 'Picked up and fixed it.')
})

test('a follow-up addressed to an app task continues in Main', async () => {
  const id = await threadService.open({ botId: PARENT, title: 'Review', origin: { platform: 'app', label: 'OpenHut' } })
  await delegations.steer({ botId: PARENT, id, message: 'Verify the result.' })
  const reply = (await replies(PARENT)).at(-1)!
  assert.equal((reply.metadata as { taskId: string }).taskId, id)
  assert.equal((await threadService.history(id)).answer, textOf(reply))
  assert.deepEqual((await thread(id)).messages, [])
})

test('a channel worker reports only to that channel', async t => {
  const parentId = await threadService.placeThread({ botId: PARENT, place: { platform: 'slack', chat_id: 'C1', chat_name: 'Design' } })
  const flush = chat.flush.bind(chat)
  t.mock.method(chat, 'flush', async (id: string) => { if (id !== parentId) await flush(id) })
  woken.length = 0
  const { id } = await start('ok', 'Private channel brief', parentId)
  await settle(id)
  const reports = (await threadService.messages(parentId)).filter(each => textOf(each.message)?.includes('Fixed the button.'))
  assert.equal(reports.length, 1)
  assert.equal(woken.length, 0)
})

test('a run cut off before it finished is picked up again in the same session', async () => {
  const { id } = await start('crash')
  await settle(id)
  assert.equal((await row(id)).status, 'done')
  assert.equal((await row(id)).restarts, 1)
  assert.equal(textOf((await replies(id)).at(-1)!), 'Picked up and fixed it.')
})

test('a long log is read in pieces from where the last read stopped', async () => {
  const { id } = await start('big')
  await settle(id)
  assert.equal((await row(id)).status, 'done')
  assert.equal(workOf((await replies(id)).at(-1)!)?.calls.length, 402, 'every call is kept although the log is far over one exec answer')
})

test('a failed launch during a Main turn is reviewed once after that turn finishes', { timeout: 5000 }, async t => {
  woken.length = 0
  const exec = agentd.exec
  t.mock.method(agentd, 'exec', async (input: Parameters<typeof exec>[0]) => input.command.includes('nohup')
    ? { output: '', code: -1, timedOut: true } : exec(input))
  await inbox.receive({ botId: PARENT, where: PARENT, said: [{ author: 'coderown@example.com', ref: 'failed-launch', at: new Date(), text: 'Check my repo permissions' }] })
  const [initial, review] = (await replies(PARENT)).slice(-2)
  assert.equal(textOf(initial!), 'The worker could not start.')
  assert.equal(textOf(review!), 'Reviewed the worker report.')
  const [worker] = initial!.parts.find(part => part.type === 'data-runs')!.data as { id: string }[]
  assert.equal((await row(worker!.id)).status, 'failed')
  assert.match((await thread(worker!.id)).progress?.waitingOn ?? '', /Didn't start: its computer gave no answer/)
  assert.equal(woken.length, 1)
  assert.match(woken[0]!, /Didn't start: its computer gave no answer/)
})

test('a run cut off twice pauses and tells the bot how to carry on', async () => {
  woken.length = 0
  writeFileSync(join(home, 'mode'), 'crash')
  const { id } = await start('crash', 'Fix it')
  await db.updateTable('delegation').set({ restarts: 1 }).where('thread_id', '=', id).execute()
  await settle(id)
  assert.equal((await row(id)).status, 'paused')
  assert.equal((await thread(id)).progress?.state, 'blocked')
  assert.match(woken[0]!, /It was cut off\. To carry on, call delegate with id/)
})

test('a job that keeps failing stops after two tries of its own and says so, and goes on only when a person writes', async () => {
  const { id } = await start('always', 'Keeps failing')
  await settle(id)
  assert.equal((await row(id)).restarts, 1, 'the first try of its own is the automatic one')
  const again = { botId: PARENT, parentId: (await row(id)).parent_id, coder: 'claude' as const, brief: 'Keeps failing', fresh: true }
  assert.match(await delegations.carryOn(again) ?? '', /^Sent to/, 'a fresh session is no way around the count')
  await settle(id)
  assert.equal((await row(id)).restarts, 2, 'the bot carrying on counts as the second')
  assert.match(woken.at(-1)!, /OpenHut won't start it again by itself\. Tell the person/)
  const replied = (await replies(id)).length
  assert.match(await delegations.steer({ botId: PARENT, id, message: 'Once more' }), /^Not sent/)
  assert.match(await delegations.carryOn(again) ?? '', /^Not sent/)
  assert.equal(await delegations.carryOn({ ...again, person: true }), undefined, 'a person may ask for a fresh one')
  await inbox.receive({ botId: PARENT, where: id, said: [{ ref: 'alone', at: new Date(), author: 'Builder', text: 'Go on' }] })
  assert.equal((await row(id)).status, 'paused')
  assert.equal((await replies(id)).length, replied, 'nothing starts it again by itself')
  writeFileSync(join(home, 'mode'), 'ok')
  assert.match(await delegations.steer({ botId: PARENT, id, message: 'Try again', person: true }), /Sent to/)
  assert.deepEqual([(await row(id)).status, (await row(id)).restarts], ['working', 0])
  await settle(id)
  assert.equal((await row(id)).status, 'done')
})

test('a run killed mid-way is picked up again, even when its last log line is long', async () => {
  const { id } = await start('killed')
  await settle(id)
  assert.equal((await row(id)).status, 'done', 'a long JSON line is the log, not an error message')
  assert.equal((await row(id)).restarts, 1)
})

test('a run whose CLI quits with an error fails with that error instead of resuming', async () => {
  const { id } = await start('broken')
  await settle(id)
  assert.equal((await row(id)).status, 'failed')
  assert.match((await thread(id)).progress?.waitingOn ?? '', /native binary not installed/)
  assert.equal((await row(id)).restarts, 0)
})

test('stop pauses a run, and a message carries on in the same thread and session', async () => {
  woken.length = 0
  const { id } = await start('ok')
  const first = await row(id)
  assert.match(await delegations.stop({ botId: PARENT, id }), /Stopped Claude Code/)
  assert.equal((await row(id)).status, 'paused')
  assert.equal(woken.length, 0, 'stopping is the bot\'s own doing, so no wake')
  assert.match(await delegations.steer({ botId: PARENT, id, message: 'Go on' }), /Sent to/)
  await runs.stop({ row: first })
  assert.equal((await row(id)).status, 'working', 'a delayed stop for the old attempt cannot kill its replacement')
  await settle(id)
  assert.equal(textOf((await replies(id)).at(-1)!), 'Picked up and fixed it.', 'resumed in its session')
  assert.deepEqual((await thread(id)).messages.filter((message) => message.role === 'user').map((message) => textOf(message)), ['Fix the button', 'Go on'])
})

test('what was sent to a run before its stop is stopped too, and a later message starts it again', async () => {
  const { id } = await start('hang')
  await delegations.steer({ botId: PARENT, id, message: 'Also the footer' })
  await delegations.stop({ botId: PARENT, id })
  await chat.flush(id)
  assert.equal((await row(id)).status, 'paused')
  writeFileSync(join(home, 'mode'), 'ok')
  await delegations.steer({ botId: PARENT, id, message: 'Go on' })
  await settle(id)
  assert.equal((await row(id)).status, 'done')
})

test('a step of a run that uses an app is named after the app, and its lookups are left out', async (t) => {
  t.mock.method(connectionService, 'tools', async () => [{ name: 'notion_delete_page', spec: { name: 'delete_page', annotations: { destructiveHint: true } }, connection: { id: 'cn_1', name: 'Notion' } }])
  const call = (name: string, input: Record<string, unknown>) => ({ type: 'call' as const, id: name, call: appCall({ name, input }) })
  const shown = await named({ botId: PARENT, notes: [call('list_tools', {}), call('call_tool', { name: 'notion_delete_page', arguments: {} }), call('call_tool', { name: 'notion_delete_page', description: 'Remove the old page', arguments: {} }), { type: 'text', text: 'Gone.' }] })
  assert.deepEqual(shown.map((note) => note.type === 'call' ? [note.call.label, (note.call as { app?: string }).app] : note.type), [['Delete page in Notion', 'Notion'], ['Remove the old page', 'Notion'], 'text'])
})

test('stopping a task stops its coder and says so once where it was asked, without waking the bot', async () => {
  woken.length = 0
  const actor = { id: 'usr_coderown', email: 'coderown@example.com', role: 'owner' as const }
  const parentId = await threadService.open({ botId: PARENT, title: 'Ship the button', origin: { platform: 'app', label: 'OpenHut' } })
  const slack = { platform: 'slack', chat_id: 'C1', thread_id: '1.1', chat_name: '#paint' }
  const slackId = await threadService.open({ botId: PARENT, key: 'slack:C1:1.1', title: 'Paint the button', origin: { platform: 'slack', label: 'Slack' }, place: slack })
  writeFileSync(join(home, 'mode'), 'hang')
  await delegations.run({ botId: PARENT, parentId: slackId, coder: 'claude', brief: 'Paint it', title: 'Paint it', cwd: home, flags: [] })
  const said = await delegations.run({ botId: PARENT, parentId, coder: 'claude', brief: 'Fix it', title: 'Fix it', cwd: home, flags: [] })
  const id = said.match(/(th_\w+)/)![1]!
  const other = await delegations.run({ botId: PARENT, parentId, coder: 'codex', brief: 'Check it', title: 'Check it', cwd: home, flags: [] })
  assert.equal((await threadService.view({ actor, id: parentId })).activeWork, true)
  await delegations.stopRuns({ actor, id: PARENT })
  assert.equal((await row(id)).status, 'working', 'stopping a reply in Main leaves the work running')
  await delegations.stopRuns({ actor, id: parentId })
  await delegations.stopRuns({ actor, id: parentId })
  assert.deepEqual([(await row(id)).status, (await row(other.match(/(th_\w+)/)![1]!)).status], ['paused', 'paused'])
  const view = await threadService.view({ actor, id: parentId })
  assert.deepEqual([view.activeWork, view.progress?.state, view.progress?.waitingOn], [false, 'blocked', null])
  await assert.rejects(delegations.stopRuns({ actor, id: slackId }), /Can't post in #paint/, 'the note goes out to Slack')
  await delegations.stopRuns({ actor, id: slackId })
  const notes = async (id: string) => (await threadService.messages(id)).map((each) => textOf(each.message)).filter((text) => text?.includes(' stopped "'))
  assert.deepEqual(await Promise.all([PARENT, parentId, slackId].map(notes)), [[], [], ['coderown stopped "Paint the button".']], 'the app shows it on the card')
  assert.equal(((await replies(id)).at(-1)!.metadata as { stoppedBy?: string }).stoppedBy, 'coderown@example.com')
  assert.equal(woken.length, 0)
})

test('stop ends the coder itself, not only the watcher, so its session is free to resume', async () => {
  const pidFile = join(home, 'coder.pid')
  rmSync(pidFile, { force: true })
  const { id } = await start('hang')
  for (let i = 0; i < 200 && !existsSync(pidFile); i++) await new Promise((resolve) => setTimeout(resolve, 25))
  const pid = Number(readFileSync(pidFile, 'utf8'))
  await delegations.stop({ botId: PARENT, id })
  const alive = () => { try { process.kill(pid, 0); return true } catch { return false } }
  for (let i = 0; i < 40 && alive(); i++) await new Promise((resolve) => setTimeout(resolve, 25))
  assert.equal(alive(), false)
})

test('a run whose computer will not start ends after 30 minutes, and goes on with what was sent to it meanwhile', async (t) => {
  const parentId = await threadService.open({ botId: PARENT, title: 'Away', origin: { platform: 'app', label: 'OpenHut' } })
  const { id } = await start('hang', 'Fix the away page', parentId)
  await delegations.steer({ botId: PARENT, id, message: 'Try again' })
  const awake = t.mock.method(sleep, 'awake', async () => { throw new Error('The computer did not start.') })
  await runs.round()
  assert.equal((await row(id)).status, 'working', 'it can still come back')
  await db.updateTable('delegation').set({ answered_at: new Date(Date.now() - 31 * 60_000) }).where('thread_id', '=', id).execute()
  const first = (await row(id)).reply_id!
  writeFileSync(join(home, 'mode'), 'ok')
  awake.mock.mockImplementationOnce(async () => { throw new Error('The computer did not start.') })
  awake.mock.mockImplementation(async () => {})
  await runs.round()
  assert.match(workOf((await replies(id)).find((each) => each.id === first)!)?.error ?? '', /stopped answering for 30 minutes/)
  await settle(id)
  assert.equal((await row(id)).status, 'done')
})

test('a run that prints what the database refuses is still followed to its end', async () => {
  const parentId = await threadService.open({ botId: PARENT, title: 'Binary', origin: { platform: 'app', label: 'OpenHut' } })
  const { id } = await start('binary', 'Read the picture', parentId)
  await settle(id)
  assert.equal((await row(id)).status, 'done')
  const words = (await replies(id)).at(-1)!.parts.flatMap((part) => part.type === 'text' ? [part.text] : [])
  assert.ok(words.some((text) => String(text).trim() === 'Read the file'), words.join(' | '))
})

test('a run that does nothing for two hours is stopped, and goes on with what was sent to it meanwhile', async () => {
  const pidFile = join(home, 'coder.pid')
  const parentId = await threadService.open({ botId: PARENT, title: 'Stuck', origin: { platform: 'app', label: 'OpenHut' } })
  const hang = async (brief: string) => {
    rmSync(pidFile, { force: true })
    const { id } = await start('silent', brief, parentId)
    for (let i = 0; i < 200 && !existsSync(pidFile); i++) await new Promise((resolve) => setTimeout(resolve, 25))
    await runs.round()
    assert.equal((await row(id)).status, 'working')
    return id
  }
  const log = (id: string) => join(home, '.openhut/coder', `${id}.jsonl`)
  const silent = (id: string) => writeFileSync(`${log(id)}.still`, '180')
  const stuck = await hang('Fix the stuck button')
  const then = new Date(Date.now() - 8 * 60 * 60_000)
  utimesSync(log(stuck), then, then)
  await runs.round()
  assert.equal((await row(stuck)).status, 'working', 'its computer slept')
  silent(stuck)
  await settle(stuck)
  assert.equal((await row(stuck)).status, 'paused')
  assert.match(workOf((await replies(stuck)).at(-1)!)?.error ?? '', /It did nothing for 2 hours/)
  const sent = await hang('Fix the stuck form')
  await delegations.steer({ botId: PARENT, id: sent, message: 'Try the other file' })
  writeFileSync(join(home, 'mode'), 'ok')
  silent(sent)
  await settle(sent)
  assert.equal((await row(sent)).status, 'done')
  assert.equal((await replies(sent)).length, 2)
})

test('a resume refused because the old process still holds the session says so plainly', async () => {
  const { id } = await start('writer')
  await settle(id)
  assert.equal((await row(id)).status, 'failed')
  assert.match((await thread(id)).progress?.waitingOn ?? '', /still finishing its last turn in this thread\. Try again in a moment\./)
})

test('a message sent while it works is answered once it finishes, with one wake at the end', async () => {
  woken.length = 0
  const { id } = await start('later')
  await db.updateTable('thread').set({ steps: JSON.stringify([{ text: 'Fix the button', done: true }]) }).where('id', '=', id).execute()
  await delegations.steer({ botId: PARENT, id, message: 'Also check the footer' })
  await settle(id)
  assert.deepEqual((await thread(id)).progress?.steps, [], 'the finished plan was for the old work')
  assert.equal(textOf((await replies(id)).at(-1)!), 'Picked up and fixed it.')
  assert.equal((await replies(id)).length, 2)
  assert.equal(woken.length, 1)
})

test('a run that ends with only a message with no words waiting reads as finished everywhere', async () => {
  woken.length = 0
  const { id } = await start('later')
  const at = new Date()
  await threadService.add({ threadId: id, messages: [{ id: threadService.inboundId({ threadId: id, at, ref: 'file-only' }), role: 'user', parts: [{ type: 'file', mediaType: 'image/png', url: '/shot.png' }], metadata: { author: 'coderown@example.com', to: [PARENT] } }] })
  await settle(id)
  assert.equal((await row(id)).status, 'done')
  assert.equal((await thread(id)).progress?.state, 'done', 'its thread no longer reads working')
  assert.doesNotMatch(await delegations.steer({ botId: PARENT, id }), /working/)
  const owner = { id: 'usr_coderown', email: 'coderown@example.com', role: 'owner' } as never
  assert.equal((await delegations.list({ actor: owner, parentId: PARENT })).find((each) => each.id === id)?.state, 'done')
  assert.equal(woken.length, 1, 'the chat that started it hears it finished')
})

test('a new brief from the same thread carries on its last run, in the same session, for a day', async () => {
  const { id } = await start('ok')
  await settle(id)
  const later = new Date()
  assert.equal(await delegations.startedSince({ parentIds: [PARENT], since: later }), undefined)
  await delegations.steer({ botId: PARENT, id })
  assert.equal(await delegations.startedSince({ parentIds: [PARENT], since: later }), undefined, 'only checking it adds no card')
  assert.match(await delegations.carryOn({ botId: PARENT, parentId: PARENT, coder: 'claude', brief: 'Now the footer' }) ?? '', /Sent to/)
  assert.deepEqual((await delegations.startedSince({ parentIds: [PARENT], since: later }))?.data, [{ id, coder: 'claude', title: 'Fix the button' }], 'the reply that carried it on carries its card')
  await settle(id)
  assert.deepEqual((await thread(id)).messages.filter((message) => message.role === 'user').map((message) => textOf(message)), ['Fix the button', 'Now the footer'])
  assert.equal(textOf((await replies(id)).at(-1)!), 'Picked up and fixed it.', 'resumed in its session')
  assert.deepEqual((await thread(id)).progress?.steps, [], 'the finished plan was for the old work')
  await db.updateTable('delegation').set({ finished_at: new Date(Date.now() - 25 * 60 * 60_000) }).where('parent_id', '=', PARENT).execute()
  assert.equal(await delegations.carryOn({ botId: PARENT, parentId: PARENT, coder: 'claude', brief: 'Something else' }), undefined, 'a run finished more than a day ago starts fresh')
})

test('a page published for a run appears only in the parent chat', async () => {
  const { id } = await start('ok')
  await settle(id)
  assert.ok(await runs.made({ botId: PARENT, threadId: id, card: { id: 'art_1', title: 'Report', kind: 'page', access: 'private', size: 10 } }))
  const pages = async (chat: string) => (await thread(chat)).messages.flatMap(message => message.parts.filter(part => part.type === 'data-artifact'))
  assert.deepEqual(await pages(id), [])
  assert.deepEqual((await pages(PARENT)).map(page => page.id), ['art_1'])
  assert.equal(await runs.made({ botId: 'ag_other', threadId: id, card: { id: 'art_1', title: 'Report', kind: 'page', access: 'private', size: 10 } }), false)
})

test('a task and its coder leave cards in the chat that started the task', async () => {
  const botId = 'ag_cardhome'
  await db.insertInto('agent').values({ id: botId, name: 'Designer', owner_id: 'usr_coderown', instructions: '#', model: 'sonnet', net: 111, channel_key: seal('p'.repeat(48)), coders: ['claude'] }).execute()
  const root = threadService.newMessageId()
  await threadService.add({ threadId: botId, messages: [{ id: root, role: 'user', parts: [{ type: 'text', text: 'Build a preview' }] }] })
  const task = await threadService.startOn({ botId, messageId: root, to: [] })
  const run = await runs.start({ botId, parentId: task, coder: 'claude', title: 'Build', cwd: home, flags: [] })
  await runs.made({ botId, threadId: run, card: { id: 'art_nested', title: 'Draft', kind: 'page', access: 'private', size: 10 } })
  await threadService.card({ threadId: task, botId, part: { type: 'data-asks', id: 'ask_nested', data: ['ask_nested'] } })
  const cards = async (id: string) => (await thread(id)).messages.flatMap(message => message.parts.filter(part => part.type === 'data-artifact' || part.type === 'data-asks').map(part => part.type))
  assert.deepEqual(await cards(run), [])
  assert.deepEqual(await cards(task), ['data-asks'], 'the task API still carries the original result for integrations')
  assert.deepEqual((await cards(botId)).sort(), ['data-artifact', 'data-asks'])
  assert.ok(!(await thread(PARENT)).messages.some(message => message.parts.some(part => part.id === 'art_nested')))
})

test('a cwd under ~ is the home folder, and any other is taken as written', async () => {
  const cd = async (cwd: string) => (await run('sh', ['-c', `cd ${folder(cwd)} && pwd`], { env: { ...process.env, HOME: home } })).stdout.trim()
  assert.equal(await cd('~'), (await cd(home)))
  assert.equal(folder("/tmp/it's"), "'/tmp/it'\\''s'")
})

test('a result is not the end while Claude Code is still running, as when a background job wakes it again', async () => {
  woken.length = 0
  const { id } = await start('later')
  await settle(id)
  assert.equal(textOf((await replies(id)).at(-1)!), 'Fixed the button.', 'the last result counts, not the first')
  assert.deepEqual(workOf((await replies(id)).at(-1)!)?.calls.map((call) => call.label), ['Plan 1/2 · Fix it', 'Write a file', 'Edit a file'])
  assert.equal(woken.length, 1, 'one wake, at the real end')
})

test('nothing polls: the run\'s own ping when it exits brings the result to the bot', async () => {
  const { createServer } = await import('node:http')
  woken.length = 0
  const pings: string[] = []
  const gateway = createServer((req, res) => {
    const [, , threadId, kind] = (req.url ?? '').split('/')
    pings.push(kind!)
    void runs.ping({ botId: PARENT, threadId: threadId! }).then((known) => res.writeHead(known ? 202 : 404).end())
  })
  await new Promise<void>((ready) => gateway.listen(0, '127.0.0.1', ready))
  process.env.OPENHUT_GATEWAY = `http://127.0.0.1:${(gateway.address() as { port: number }).port}`
  try {
    const { id } = await start('ok')
    for (let i = 0; i < 200 && !woken.length; i++) await new Promise((resolve) => setTimeout(resolve, 25))
    assert.equal((await row(id)).status, 'done')
    assert.ok(pings.includes('ended'))
    assert.equal(woken.length, 1)
    assert.equal(await runs.ping({ botId: 'ag_someoneelse', threadId: id }), false, 'a bot can only ping its own runs')
  } finally {
    delete process.env.OPENHUT_GATEWAY
    gateway.close()
  }
})

test('one ping reads a long log to the end, not one capped piece per ping', async () => {
  const { id } = await start('big')
  for (let i = 0; i < 400 && !existsSync(join(home, '.openhut/coder', `${id}.jsonl.exit`)); i++) await new Promise((resolve) => setTimeout(resolve, 25))
  await runs.ping({ botId: PARENT, threadId: id })
  assert.equal((await row(id)).status, 'done')
})
