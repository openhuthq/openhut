import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { progress } from '../../../src/plugins/progress/index.ts'
import { checksOf, prWatch } from '../../../src/plugins/progress/prs.ts'
import { PR_FAILS, settle } from '../../../src/plugins/progress/service.ts'
import { github } from '../../../src/plugins/github/broker.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { threadService } from '../../../src/server/threads/thread-service.ts'
import { appWakes } from '../chat/app-wakes.ts'
import { addPeople } from '../../server/people.ts'

await migrate()
appWakes()
await addPeople({ id: 'usr_prown', email: 'pr@example.com', role: 'member', removed_at: null })
await db.insertInto('agent').values({ id: 'ag_progone1', name: 'Ops', owner_id: 'usr_prown', shared: false, instructions: '#', model: 'sonnet', net: 150, channel_key: seal('k'.repeat(48)) }).execute()
const OWNER = { id: 'usr_prown', email: 'pr@example.com', role: 'member' as const }
const app = { id: 1, slug: 'acme', name: 'acme', owner: 'acme', ownerType: 'Organization' as const, ownerAvatar: '', pem: '', botId: 1 }
mock.method(github, 'app', () => app)
mock.method(github, 'gitToken', async () => 'ghs_fake')

type Pull = { status: number; state?: 'open' | 'closed'; merged?: boolean; checks?: { status: string; conclusion?: string }[]; commit?: string }

function fakeGithub(t: { mock: { method: typeof test.mock.method } }, pulls: Map<number, Pull>) {
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    const url = new URL(input)
    const limit = { 'x-ratelimit-remaining': '4000', 'x-ratelimit-reset': String(Math.ceil(Date.now() / 1000) + 3600) }
    const number = Number(/\/pulls\/(\d+)$/.exec(url.pathname)?.[1] ?? /\/commits\/sha(\d+)\//.exec(url.pathname)?.[1])
    const pull = pulls.get(number)
    if (!pull) return new Response('Not Found', { status: 404, headers: limit })
    if (url.pathname.includes('/check-runs')) return Response.json({ check_runs: pull.checks ?? [] }, { headers: limit })
    if (url.pathname.endsWith('/status')) return pull.commit === 'refused' ? new Response('Resource not accessible by integration', { status: 403, headers: limit }) : Response.json({ state: pull.commit ?? 'pending', total_count: pull.commit ? 1 : 0 }, { headers: limit })
    if (pull.status !== 200) return new Response(pull.status === 304 ? null : 'nope', { status: pull.status, headers: limit })
    return Response.json({ state: pull.state, merged: pull.merged ?? false, merged_at: pull.merged ? '2026-11-29T10:00:00Z' : null, title: `PR ${number}`, head: { sha: `sha${number}` } }, { headers: limit })
  })
}

let n = 0
async function thread(): Promise<{ id: string; ctx: { bot: { id: string }; origin: { platform: string; chat_id: string } } }> {
  const id = `th_progrs0${++n}`
  await db.insertInto('thread').values({ id, agent_id: 'ag_progone1', title: `Work ${n}`, origin: JSON.stringify({ platform: 'app', chat_id: id }) }).execute()
  return { id, ctx: { bot: { id: 'ag_progone1' }, origin: { platform: 'api_server', chat_id: `${id}.1` } } }
}
const update = (input: Record<string, unknown>, ctx: object) => progress.tools!.update_thread!.run(input as never, ctx as never)
const stateOf = (id: string) => db.selectFrom('thread').select(['progress_state', 'waiting_on']).where('id', '=', id).executeTakeFirstOrThrow()
const rewind = () => db.updateTable('thread_link').set({ checked_at: new Date(Date.now() - 20 * 60_000) }).execute()

test('checks read failing over pending over passing; an open PR is review, all closed is done, only gone ones need you', () => {
  assert.equal(checksOf([]), null)
  assert.equal(checksOf([{ status: 'completed', conclusion: 'failure' }, { status: 'in_progress' }]), 'failing')
  assert.equal(checksOf([{ status: 'completed', conclusion: 'success' }, { status: 'in_progress' }]), 'pending')
  assert.deepEqual(settle([{ number: 1, state: 'open' }, { number: 2, state: 'merged' }]), { state: 'in_review', waitingOn: null })
  assert.deepEqual(settle([{ number: 1, state: 'closed' }, { number: 2, state: 'merged' }]), { state: 'done', waitingOn: null })
  assert.deepEqual(settle([{ number: 3, state: 'gone' }]), { state: 'needs_you', waitingOn: '#3 can\'t be found on GitHub anymore' })
})

test('a thread gets state, steps and links, and shows them in its view', async () => {
  const { id, ctx } = await thread()
  await assert.rejects(update({ state: 'needs_you' }, ctx), /waiting_on/)
  assert.equal(await update({ steps: [{ text: 'Find it', done: true }, { text: 'Fix it', done: false }] }, ctx), '"Work 1": Working.')
  assert.equal(await update({ state: 'needs_you', waiting_on: 'Mo to pick a date' }, ctx), '"Work 1": Waiting for a person (Mo to pick a date).')
  assert.equal(await update({ issue: 'https://linear.app/acme/issue/ap-12' }, ctx), 'Linked AP-12. "Work 1": Waiting for a person (Mo to pick a date).')
  const view = await threadService.view({ actor: OWNER, id })
  assert.deepEqual({ ...view.progress, at: undefined, links: view.progress?.links.map(({ at: _, ...link }) => link) }, { at: undefined, state: 'needs_you', waitingOn: 'Mo to pick a date', steps: [{ text: 'Find it', done: true }, { text: 'Fix it', done: false }], links: [{ url: 'https://linear.app/acme/issue/AP-12', kind: 'issue', label: 'AP-12', title: null, state: null, checks: null }] })
  assert.match(await progress.tools!.list_work!.run({}, { bot: { id: 'ag_progone1' } } as never) as string, new RegExp(`thread ${id} "Work 1": Waiting for a person \\(Mo to pick a date\\)`))
})

test('a plan whose steps were never ticked reads Working only while something runs', async () => {
  const { id, ctx } = await thread()
  await update({ state: 'working', steps: [{ text: 'Find it', done: true }, { text: 'Fix it', done: false }] }, ctx)
  const shown = async () => {
    const { activeWork, progress: plan } = await threadService.view({ actor: OWNER, id })
    return [activeWork, plan?.state]
  }
  assert.deepEqual(await shown(), [false, 'done'])
  const worker = await threadService.openRun({ botId: 'ag_progone1', parentId: id, title: 'Fix it' })
  await db.insertInto('delegation').values({ thread_id: worker, parent_id: id, lead_id: 'ag_progone1', coder: 'codex', status: 'working' }).execute()
  assert.deepEqual(await shown(), [true, 'working'])
  await db.updateTable('delegation').set({ status: 'done' }).where('thread_id', '=', worker).execute()
  assert.deepEqual(await shown(), [false, 'done'])
})

test('a linked PR puts the thread in review; the watcher moves it to done once every PR merges or closes', async (t) => {
  const { id, ctx } = await thread()
  await update({ state: 'working', pr: 'https://github.com/acme/app/pull/812' }, ctx)
  await update({ pr: 'https://github.com/acme/app/pull/815' }, ctx)
  assert.deepEqual(await stateOf(id), { progress_state: 'in_review', waiting_on: null })
  const pulls = new Map<number, Pull>([[812, { status: 200, state: 'closed', merged: true }], [815, { status: 200, state: 'open', checks: [{ status: 'in_progress' }] }]])
  fakeGithub(t, pulls)
  prWatch.resetBudget()
  await prWatch.round()
  assert.equal((await stateOf(id)).progress_state, 'in_review')
  pulls.set(815, { status: 200, state: 'closed' })
  await rewind()
  assert.equal((await prWatch.round())?.moved, 1)
  assert.deepEqual(await stateOf(id), { progress_state: 'done', waiting_on: null })
})

test('a PR shows a Vercel status beside its check runs, and a rerun changes it while the PR itself stays the same', async (t) => {
  const { ctx } = await thread()
  await update({ pr: 'https://github.com/acme/app/pull/4' }, ctx)
  const pull: Pull = { status: 200, state: 'open', checks: [{ status: 'completed', conclusion: 'success' }], commit: 'failure' }
  fakeGithub(t, new Map([[4, pull]]))
  prWatch.resetBudget()
  const checks = async () => {
    await rewind()
    await prWatch.round()
    return (await db.selectFrom('thread_link').select('checks').where('number', '=', 4).executeTakeFirstOrThrow()).checks
  }
  assert.equal(await checks(), 'failing')
  Object.assign(pull, { status: 304, commit: 'success' })
  assert.equal(await checks(), 'passing')
  Object.assign(pull, { commit: 'refused' })
  assert.equal(await checks(), 'passing', 'an app that may not read statuses still shows its check runs')
})

test('a PR that disappears puts its thread in needs you and wakes Main; 403 stops checking at once', async (t) => {
  const gone = await thread()
  const refused = await thread()
  await update({ pr: 'https://github.com/acme/app/pull/3' }, gone.ctx)
  await update({ pr: 'https://github.com/acme/app/pull/2' }, refused.ctx)
  fakeGithub(t, new Map([[2, { status: 403 }]]))
  prWatch.resetBudget()
  await prWatch.round()
  assert.equal((await db.selectFrom('thread_link').select('fails').where('number', '=', 2).executeTakeFirstOrThrow()).fails, PR_FAILS)
  assert.equal((await stateOf(refused.id)).progress_state, 'in_review')
  assert.deepEqual(await stateOf(gone.id), { progress_state: 'needs_you', waiting_on: '#3 can\'t be found on GitHub anymore' })
  const main = await threadService.messages('ag_progone1')
  const report = main.find(each => (each.message.metadata as { mainTask?: string })?.mainTask === gone.id)
  assert.match(String(report?.message.parts[0].text), /#3 can't be found/)
  assert.deepEqual(await threadService.unanswered({ threadId: gone.id, botId: 'ag_progone1' }), [])
})

test('a bot\'s main chat holds its own progress: the checklist shows in its view, never as a second chat, and the next work replaces finished work', async () => {
  await db.insertInto('agent').values({ id: 'ag_progmain', name: 'Builder', owner_id: 'usr_prown', shared: false, instructions: '#', model: 'sonnet', net: 151, channel_key: seal('m'.repeat(48)) }).execute()
  const main = { bot: { id: 'ag_progmain' }, origin: { platform: 'api_server', chat_id: 'ag_progmain' } }
  assert.equal(await update({ title: 'Ship the login fix', steps: [{ text: 'Find it', done: true }, { text: 'Fix it', done: false }] }, main), '"Ship the login fix": Working.')
  assert.equal(await update({ issue: 'https://linear.app/acme/issue/ap-77' }, main), 'Linked AP-77. "Ship the login fix": Working.')
  const view = await threadService.view({ actor: OWNER, id: 'ag_progmain' })
  assert.equal(view.title, 'Builder')
  assert.deepEqual(view.progress?.steps, [{ text: 'Find it', done: true }, { text: 'Fix it', done: false }])
  assert.deepEqual(view.progress?.links.map((each) => each.label), ['AP-77'])
  await db.insertInto('message').values({ id: 'msg_progmain01', thread_id: 'ag_progmain', body: JSON.stringify({ id: 'msg_progmain01', role: 'user', parts: [{ type: 'text', text: 'Fix the login' }], metadata: { author: 'pr@example.com' } }) }).execute()
  threadService.reread()
  const listed = (await threadService.list({ actor: OWNER })).filter((each) => each.agentId === 'ag_progmain')
  assert.deepEqual(listed.map((each) => [each.id, each.progress?.state]), [['ag_progmain', 'done']], 'nothing runs')
  assert.equal((await threadService.all()).filter((id) => id === 'ag_progmain').length, 1)
  await update({ state: 'done' }, main)
  assert.equal((await threadService.view({ actor: OWNER, id: 'ag_progmain' })).progress?.state, 'done')
  assert.equal(await update({ steps: [{ text: 'Write the release notes', done: false }] }, main), '"Builder": Working.')
  const next = await threadService.view({ actor: OWNER, id: 'ag_progmain' })
  assert.deepEqual({ ...next.progress, at: undefined }, { at: undefined, state: 'done', waitingOn: null, steps: [{ text: 'Write the release notes', done: false }], links: [] })
})

test('a task shows its worker\'s plan and reason, and keeps the worker\'s log in its history', async () => {
  const botId = 'ag_progone1'
  const parentId = await threadService.open({ botId, title: 'Timer', origin: { platform: 'app', label: 'OpenHut' } })
  const worker = await threadService.openRun({ botId, parentId, title: 'Check iOS' })
  for (const id of [parentId, worker]) await threadService.add({ threadId: id, messages: [{ id: threadService.newMessageId(), role: 'assistant', parts: [{ type: 'text', text: 'Checking' }] }] })
  await db.insertInto('delegation').values({ thread_id: worker, parent_id: parentId, lead_id: botId, coder: 'codex', status: 'working' }).execute()
  await db.updateTable('thread').set({ progress_state: 'working', steps: JSON.stringify([{ text: 'Check on iOS', done: false }]) }).where('id', '=', worker).execute()
  const shown = async () => (await threadService.list({ actor: OWNER, agentId: botId })).filter((row) => row.id === worker || row.id === parentId).map((row) => [row.id, row.progress?.state, row.progress?.waitingOn, row.progress?.steps[0]?.text])
  assert.deepEqual(await shown(), [[parentId, 'working', null, 'Check on iOS']])
  await db.updateTable('delegation').set({ status: 'failed' }).where('thread_id', '=', worker).execute()
  await db.updateTable('thread').set({ progress_state: 'needs_you', waiting_on: 'Approve' }).where('id', '=', worker).execute()
  assert.deepEqual(await shown(), [[parentId, 'needs_you', 'Approve', 'Check on iOS']])
  await db.updateTable('thread').set({ progress_state: 'blocked', waiting_on: 'Computer unavailable', progress_at: new Date() }).where('id', '=', worker).execute()
  await db.updateTable('thread').set({ progress_state: 'working', progress_at: new Date(Date.now() - 60_000) }).where('id', '=', parentId).execute()
  assert.deepEqual(await shown(), [[parentId, 'blocked', 'Computer unavailable', 'Check on iOS']])
  const history = await threadService.history(parentId)
  assert.deepEqual(history.runs.map(({ id, coder, steps }) => [id, coder, steps[0]?.text]), [[worker, 'codex', 'Check on iOS']])
})
