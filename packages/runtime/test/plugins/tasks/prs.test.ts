import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { tasks } from '../../../src/plugins/tasks/index.ts'
import { checksOf, prWatch } from '../../../src/plugins/tasks/prs.ts'
import { PR_FAILS, taskService } from '../../../src/plugins/tasks/service.ts'
import { github } from '../../../src/plugins/broker/github.ts'
import { HttpError } from '../../../src/server/platform/http-error.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { appWakes } from '../chat/app-wakes.ts'
import { addPeople } from '../../server/people.ts'

await migrate()
const { told } = appWakes()
await addPeople({ id: 'usr_prown', email: 'pr@example.com', role: 'member', removed_at: null })
await db.insertInto('agent').values({ id: 'ag_prone', name: 'Ops', owner_id: 'usr_prown', owner: 'pr@example.com', shared: false, instructions: '#', model: 'sonnet', net: 150, channel_key: seal('k'.repeat(48)) }).execute()
const ctx = { agent: { id: 'ag_prone', owner_id: 'usr_prown', net: 150 }, origin: { platform: 'api_server', chat_id: 'ag_prone' } }
const app = { id: 1, slug: 'acme', name: 'acme', owner: 'acme', ownerType: 'Organization' as const, ownerAvatar: '', pem: '', botId: 1 }

const fake: { app: typeof app | undefined; token: () => Promise<string> } = { app, token: async () => 'ghs_fake' }

type Pull = { status: number; state?: 'open' | 'closed'; merged?: boolean; etag?: string; checks?: { status: string; conclusion?: string }[] }

function fakeGithub(t: { mock: { method: typeof test.mock.method } }, pulls: Map<number, Pull>, remaining = 4000) {
  const seen: { path: string; etag: string | null }[] = []
  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    const url = new URL(input)
    const headers = new Headers(init.headers)
    seen.push({ path: url.pathname, etag: headers.get('if-none-match') })
    const limit = { 'x-ratelimit-remaining': String(remaining), 'x-ratelimit-reset': String(Math.ceil(Date.now() / 1000) + 3600) }
    const number = Number(/\/pulls\/(\d+)$/.exec(url.pathname)?.[1] ?? /\/commits\/sha(\d+)\//.exec(url.pathname)?.[1])
    const pull = pulls.get(number)
    if (!pull) return new Response('Not Found', { status: 404, headers: limit })
    if (url.pathname.includes('/check-runs')) return Response.json({ check_runs: pull.checks ?? [] }, { headers: limit })
    if (pull.etag && headers.get('if-none-match') === pull.etag) return new Response(null, { status: 304, headers: limit })
    if (pull.status !== 200) return new Response('nope', { status: pull.status, headers: limit })
    return Response.json({ state: pull.state, merged: pull.merged ?? false, merged_at: pull.merged ? '2026-11-29T10:00:00Z' : null, title: `PR ${number}`, head: { sha: `sha${number}` } }, { headers: { ...limit, ...pull.etag && { etag: pull.etag } } })
  })
  return seen
}

async function made(title: string, prs: number[]): Promise<string> {
  const id = /tk_[a-z0-9]+/.exec(await tasks.tools.create_task.run({ title }, ctx) as string)![0]
  for (const number of prs) await tasks.tools.update_task.run({ task: id, pr: `https://github.com/acme/app/pull/${number}` }, ctx)
  return id
}

const stateOf = async (id: string) => (await db.selectFrom('task').select(['state', 'blocked_on']).where('id', '=', id).executeTakeFirstOrThrow())
const prOf = async (number: number) => db.selectFrom('task_pr').selectAll().where('number', '=', number).executeTakeFirstOrThrow()
const rewind = () => db.updateTable('task_pr').set({ checked_at: new Date(Date.now() - 20 * 60_000) }).execute()

mock.method(github, 'app', () => fake.app)
mock.method(github, 'gitToken', () => fake.token())

test.beforeEach(async () => {
  fake.app = app
  fake.token = async () => 'ghs_fake'
  prWatch.resetBudget()
  await db.deleteFrom('task').execute()
})

test('checks read failing over pending over passing, and none means no checks', () => {
  assert.equal(checksOf([]), null)
  assert.equal(checksOf([{ status: 'completed', conclusion: 'success' }, { status: 'in_progress' }]), 'pending')
  assert.equal(checksOf([{ status: 'completed', conclusion: 'failure' }, { status: 'in_progress' }]), 'failing')
  assert.equal(checksOf([{ status: 'completed', conclusion: 'success' }, { status: 'completed', conclusion: 'skipped' }]), 'passing')
})

test('a merge with another PR still open keeps review; once the last one merges the task is done; ETags make repeat checks free', async (t) => {
  const id = await made('Fix the Safari login redirect', [812, 815])
  const pulls = new Map<number, Pull>([[812, { status: 200, state: 'closed', merged: true }], [815, { status: 200, state: 'open', etag: '"e815"', checks: [{ status: 'in_progress' }] }]])
  const seen = fakeGithub(t, pulls)
  const first = await prWatch.round()
  assert.deepEqual({ ...first, ms: 0 }, { checked: 2, moved: 0, failed: 0, remaining: 4000, ms: 0 })
  assert.deepEqual(await stateOf(id), { state: 'review', blocked_on: null })
  assert.deepEqual([(await prOf(812)).state, (await prOf(815)).state, (await prOf(815)).checks, (await prOf(815)).title], ['merged', 'open', 'pending', 'PR 815'])
  assert.equal(await prWatch.round(), undefined)
  await rewind()
  seen.length = 0
  pulls.set(815, { ...pulls.get(815)!, checks: [{ status: 'completed', conclusion: 'success' }] })
  await prWatch.round()
  assert.deepEqual(seen, [{ path: '/repos/acme/app/pulls/815', etag: '"e815"' }, { path: '/repos/acme/app/commits/sha815/check-runs', etag: null }])
  assert.equal((await prOf(815)).checks, 'passing')
  await rewind()
  seen.length = 0
  await prWatch.round()
  assert.deepEqual(seen, [{ path: '/repos/acme/app/pulls/815', etag: '"e815"' }])
  pulls.set(815, { status: 200, state: 'closed', merged: true })
  await rewind()
  assert.equal((await prWatch.round())?.moved, 1)
  assert.deepEqual(await stateOf(id), { state: 'done', blocked_on: null })
  const events = (await taskService.detail({ actor: { id: 'usr_prown', email: 'pr@example.com', role: 'member' }, id })).activity.filter((each) => each.kind === 'pr').map((each) => `${each.by.kind} #${each.pr?.number} ${each.pr?.event}`)
  assert.deepEqual(events, ['agent #812 opened', 'agent #815 opened', 'github #812 merged', 'github #815 merged'])
  assert.ok(!told.some((each) => each.agentId === 'ag_prone' && each.text.includes('#812')), 'a merge tells nobody')
})

test('a task whose pull requests all close without merging closes itself, whatever its state, once; a task someone reopens stays open', async (t) => {
  const id = await made('Bump the SDK', [900])
  const parked = await made('Rename the billing page', [901])
  await tasks.tools.update_task.run({ task: parked, state: 'doing' }, ctx)
  fakeGithub(t, new Map([[900, { status: 200, state: 'closed' }], [901, { status: 200, state: 'closed' }]]))
  await prWatch.round()
  assert.deepEqual(await stateOf(id), { state: 'canceled', blocked_on: null })
  assert.deepEqual(await stateOf(parked), { state: 'canceled', blocked_on: null })
  const detail = await taskService.detail({ actor: { id: 'usr_prown', email: 'pr@example.com', role: 'member' }, id })
  assert.deepEqual(detail.activity.filter((each) => each.kind === 'state').map((each) => [each.by.kind, each.state, each.text]).at(-1), ['github', 'canceled', 'Closed because #900 closed'])
  await taskService.setState({ actor: { id: 'usr_prown', email: 'pr@example.com', role: 'member' }, id, state: 'todo' })
  await prWatch.round()
  assert.equal(await taskService.closeFinished(), 0, 'the boot sweep leaves a task someone reopened alone')
  assert.equal((await stateOf(id)).state, 'todo')
})

test('at boot, an open task whose pull requests are already all closed or merged is closed the same way', async () => {
  const stuck = await made('Retry chat lookup tools', [17943])
  const merged = await made('Ship it', [17950])
  await db.updateTable('task_pr').set({ state: 'closed' }).where('number', '=', 17943).execute()
  await db.updateTable('task_pr').set({ state: 'merged' }).where('number', '=', 17950).execute()
  await db.updateTable('task').set({ state: 'blocked', blocked_on: '#17943 was closed without merging' }).where('id', '=', stuck).execute()
  assert.equal(await taskService.closeFinished(), 2)
  assert.deepEqual(await stateOf(stuck), { state: 'canceled', blocked_on: null })
  assert.deepEqual(await stateOf(merged), { state: 'done', blocked_on: null })
  assert.equal(await taskService.closeFinished(), 0)
})

test('404 marks a PR gone, 403 stops it at once, other failures stop after 30 in a row', async (t) => {
  const id = await made('Ship the export', [1, 2, 3])
  fakeGithub(t, new Map([[2, { status: 403 }], [3, { status: 500 }]]))
  assert.deepEqual({ ...await prWatch.round(), ms: 0 }, { checked: 3, moved: 0, failed: 2, remaining: 4000, ms: 0 })
  assert.equal((await prOf(1)).state, 'gone')
  assert.equal((await prOf(2)).fails, PR_FAILS)
  assert.equal((await prOf(3)).fails, 1)
  assert.equal((await stateOf(id)).state, 'review')
  await db.updateTable('task_pr').set({ fails: PR_FAILS - 1 }).where('number', '=', 3).execute()
  await rewind()
  await prWatch.round()
  assert.equal((await prOf(3)).fails, PR_FAILS)
  await rewind()
  assert.equal(await prWatch.round(), undefined)
})

test('no GitHub on the server, a refused token or a low rate limit means no calls', async (t) => {
  await made('Tidy the README', [7])
  const seen = fakeGithub(t, new Map([[7, { status: 200, state: 'open' }]]), 120)
  fake.app = undefined
  assert.equal(await prWatch.round(), undefined)
  assert.equal(seen.length, 0)
  fake.app = app
  fake.token = async () => { throw new HttpError(403, 'Reading code is set to Never.') }
  assert.equal((await prWatch.round())?.failed, 1)
  assert.equal((await prOf(7)).fails, PR_FAILS)
  assert.equal(seen.length, 0)
  fake.token = async () => 'ghs_fake'
  await db.updateTable('task_pr').set({ fails: 0, checked_at: null }).execute()
  assert.equal((await prWatch.round())?.remaining, 120)
  await rewind()
  seen.length = 0
  assert.equal(await prWatch.round(), undefined)
  assert.equal(seen.length, 0)
})

test('closed tasks older than 90 days are cleared', async () => {
  const id = await made('Old work', [])
  await db.updateTable('task').set({ state: 'done', closed_at: new Date(Date.now() - 91 * 86_400_000) }).where('id', '=', id).execute()
  const kept = await made('Recent work', [])
  await db.updateTable('task').set({ state: 'done', closed_at: new Date() }).where('id', '=', kept).execute()
  await taskService.sweep()
  assert.deepEqual((await db.selectFrom('task').select('id').execute()).map((row) => row.id), [kept])
})
