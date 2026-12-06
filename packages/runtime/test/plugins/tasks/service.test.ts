import { test } from 'node:test'
import { replyText } from '@openhut/common/threads/reply.ts'
import { threadService } from '../../../src/server/threads/thread-service.ts'
import assert from 'node:assert/strict'
import Fastify from 'fastify'
import { agentd } from '../../../src/server/platform/agentd.ts'
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod'
import { checked, plugins } from '../../../src/core/plugins.ts'
import { tasks, ISSUE_NOTE, PR_NOTE, TASKS_PROMPT } from '../../../src/plugins/tasks/index.ts'
import { taskController } from '../../../src/plugins/tasks/routes.ts'
import { issueIn, parseIssue, parsePr, settle, similar, taskService } from '../../../src/plugins/tasks/service.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { listen, type AppEvent } from '../../../src/server/platform/events.ts'
import { answerErrors } from '../../../src/server/platform/http-error.ts'
import { seal, sha } from '../../../src/server/platform/secrets.ts'
import { taskChip } from '../../../src/server/threads/work.ts'

await migrate()
test.mock.method(agentd, 'resume', async () => { throw new Error('No computer in this test.') })
await db.insertInto('person').values([
  { id: 'usr_tkown', email: 'mo@example.com', name: 'Mo', role: 'member', removed_at: null },
  { id: 'usr_tkout', email: 'out@example.com', role: 'member', removed_at: null },
]).execute()
for (const [id, name] of [['ag_tkoneaaa', 'Ops'], ['ag_tktwoaaa', 'Growth']] as const) {
  await db.insertInto('agent').values({ id, name, owner_id: 'usr_tkown', owner: 'mo@example.com', shared: false, instructions: '#', model: 'sonnet', net: id === 'ag_tkoneaaa' ? 140 : 141, channel_key: seal('k'.repeat(48)) }).execute()
}
for (const who of ['own', 'out']) await db.insertInto('session').values({ hash: sha(`tok-${who}`), person_id: `usr_tk${who}`, expires_at: new Date(Date.now() + 60_000) }).execute()
const mo = { id: 'usr_tkown', email: 'mo@example.com', role: 'member' as const }
const as = (who: string) => ({ cookie: `openhut_session=tok-${who}` })
const app = Fastify()
answerErrors(app)
app.setValidatorCompiler(validatorCompiler)
app.setSerializerCompiler(serializerCompiler)
await app.register(taskController, { prefix: '/api/tasks' })
test.after(() => app.close())

const origin = { platform: 'api_server', chat_id: 'ag_tkoneaaa' }
const agent = (id = 'ag_tkoneaaa') => ({ agent: { id, owner_id: 'usr_tkown', net: 140 }, origin })
const idIn = (text: string) => /tk_[a-z0-9]+/.exec(text)![0]
const later = () => Date.now() + 10_000

test('PR rules: any open PR means review, a merge with none open means done, all closed means closed, a lost one needs you', () => {
  assert.deepEqual(settle([]), undefined)
  assert.deepEqual(settle([{ number: 812, state: 'merged' }, { number: 815, state: 'open' }]), { state: 'review', blockedOn: null })
  assert.deepEqual(settle([{ number: 812, state: 'merged' }, { number: 815, state: 'closed' }]), { state: 'done', blockedOn: null, note: 'Done because #812 merged' })
  assert.deepEqual(settle([{ number: 812, state: 'closed' }, { number: 815, state: 'closed' }]), { state: 'canceled', blockedOn: null, note: 'Closed because #812, #815 closed' })
  assert.deepEqual(settle([{ number: 9, state: 'gone' }]), { state: 'blocked', blockedOn: '#9 can\'t be found on GitHub anymore' })
  assert.deepEqual(parsePr('https://github.com/Acme/App/pull/42/files'.replace('/files', '')), { url: 'https://github.com/acme/app/pull/42', repo: 'acme/app', number: 42 })
  assert.throws(() => parsePr('https://gitlab.com/a/b/-/merge_requests/1'), /isn't a pull request link/)
  assert.ok(similar('Fix the Safari login redirect', 'Fix Safari login redirect bug'))
  assert.ok(!similar('Fix the Safari login redirect', 'Write the launch post'))
})

test('the agent adds and moves its own tasks; blocked needs a reason, review only comes from a PR, closed_at follows', async () => {
  const added = await tasks.tools.create_task.run({ title: 'Fix the Safari login redirect' }, agent()) as string
  assert.match(added, /^Added tk_[a-z0-9]+ "Fix the Safari login redirect" \(To do\)\.$/)
  const id = idIn(added)
  assert.match(await tasks.tools.create_task.run({ title: 'Fix Safari login redirect again' }, agent()) as string, new RegExp(`You already have ${id}`))
  await assert.rejects(tasks.tools.update_task.run({ task: id, state: 'blocked' }, agent()), /blocked_on/)
  await assert.rejects(tasks.tools.update_task.run({ task: id, state: 'review' as 'done' }, agent()), /Only a pull request/)
  await assert.rejects(tasks.tools.update_task.run({ task: id, state: 'doing' }, agent('ag_tktwoaaa')), /You have no task/)
  assert.match(await tasks.tools.update_task.run({ task: id, state: 'blocked', blocked_on: 'Mo to pick a launch date' }, agent()) as string, /needs you: Mo to pick a launch date/)
  await tasks.tools.update_task.run({ task: id, state: 'done', note: 'Shipped' }, agent())
  let row = await db.selectFrom('task').selectAll().where('id', '=', id).executeTakeFirstOrThrow()
  assert.deepEqual([row.state, row.blocked_on, !!row.closed_at], ['done', null, true])
  await tasks.tools.update_task.run({ task: id, state: 'doing' }, agent())
  row = await db.selectFrom('task').selectAll().where('id', '=', id).executeTakeFirstOrThrow()
  assert.deepEqual([row.state, row.closed_at], ['doing', null])
  assert.match(await tasks.tools.list_tasks.run({}, agent()) as string, new RegExp(`${id} · yours · In progress · Fix the Safari login redirect`))
  assert.equal(await tasks.tools.list_tasks.run({ agent: 'Growth' }, agent('ag_tktwoaaa')), 'You have no open tasks.')
  assert.match(await tasks.tools.list_tasks.run({}, agent('ag_tktwoaaa')) as string, new RegExp(`${id} · Ops · In progress`))
  assert.match(await tasks.tools.get_task.run({ task: id }, agent()) as string, /Ops: "Shipped"/)
})

test('several PRs per task: linking moves it to review, the card says what changed in this chat', async () => {
  const since = new Date(Date.now() - 1)
  const id = idIn(await tasks.tools.create_task.run({ title: 'Speed up the order sync', state: 'doing' }, agent()) as string)
  assert.match(await tasks.tools.update_task.run({ task: id, pr: 'https://github.com/acme/app/pull/812' }, agent()) as string, /^Linked #812\. .* is In review\.$/)
  await tasks.tools.update_task.run({ task: id, pr: 'https://github.com/acme/app/pull/815' }, agent())
  await tasks.tools.update_task.run({ task: id, pr: 'https://github.com/acme/app/pull/815' }, agent())
  const prs = await db.selectFrom('task_pr').select('number').where('task_id', '=', id).orderBy('number').execute()
  assert.deepEqual(prs.map((pr) => pr.number), [812, 815])
  const card = taskService.card({ agentId: 'ag_tkoneaaa', threadId: 'ag_tkoneaaa', since })
  assert.deepEqual(card?.data.find((item) => item.id === id), { id, title: 'Speed up the order sync', state: 'review', change: 'added', pr: 815 })
  assert.equal(taskService.card({ agentId: 'ag_tkoneaaa', threadId: 'ag_tkoneaaa', since }), undefined)
  const made = idIn(await tasks.tools.create_task.run({ title: 'Bump the SDK', pr: 'https://github.com/acme/app/pull/900' }, agent()) as string)
  assert.equal((await db.selectFrom('task').select('state').where('id', '=', made).executeTakeFirstOrThrow()).state, 'review')
})

test('over HTTP: everyone sees every task; only people who can use the agent cancel, reopen and add notes', async () => {
  const id = idIn(await tasks.tools.create_task.run({ title: 'Write the launch post' }, agent()) as string)
  const list = (await app.inject({ url: '/api/tasks?agent=ag_tkoneaaa', headers: as('own') })).json()
  assert.deepEqual([list.object, list.url, list.hasMore], ['list', '/api/tasks', false])
  assert.ok(list.data.some((task: { id: string; origin: { label: string } }) => task.id === id && task.origin.label === 'this chat'))
  const theirs = (await app.inject({ url: '/api/tasks?agent=ag_tkoneaaa', headers: as('out') })).json()
  assert.ok(theirs.data.some((task: { id: string; agentName: string }) => task.id === id && task.agentName === 'Ops'))
  assert.equal((await app.inject({ url: `/api/tasks/${id}`, headers: as('out') })).json().id, id)
  assert.equal((await app.inject({ method: 'POST', url: `/api/tasks/${id}/notes`, headers: as('out'), payload: { text: 'hi' } })).statusCode, 403)
  assert.equal((await app.inject({ method: 'PATCH', url: `/api/tasks/${id}`, headers: as('out'), payload: { state: 'canceled' } })).statusCode, 403)
  assert.equal((await app.inject({ method: 'PATCH', url: `/api/tasks/${id}`, headers: as('own'), payload: { state: 'done' } })).statusCode, 400)
  assert.equal((await app.inject({ method: 'PATCH', url: `/api/tasks/${id}`, headers: as('own'), payload: { state: 'todo' } })).statusCode, 409)
  const canceled = (await app.inject({ method: 'PATCH', url: `/api/tasks/${id}`, headers: as('own'), payload: { state: 'canceled' } })).json()
  assert.deepEqual([canceled.state, !!canceled.closedAt, canceled.activity.at(-1).by], ['canceled', true, { kind: 'user', id: 'usr_tkown', name: 'Mo' }])
  const reopened = (await app.inject({ method: 'PATCH', url: `/api/tasks/${id}`, headers: as('own'), payload: { state: 'todo' } })).json()
  assert.deepEqual([reopened.state, reopened.closedAt], ['todo', null])
  const noted = (await app.inject({ method: 'POST', url: `/api/tasks/${id}/notes`, headers: as('own'), payload: { text: '  Also check iPad.  ' } })).json()
  assert.deepEqual(noted.activity.at(-1), { ...noted.activity.at(-1), kind: 'note', text: 'Also check iPad.', state: null, pr: null })
  assert.equal((await app.inject({ method: 'POST', url: `/api/tasks/${id}/notes`, headers: as('own'), payload: { text: '   ' } })).statusCode, 400)
})

test('every change emits task.changed for the live socket', async () => {
  const seen: AppEvent[] = []
  listen((event) => { if (event.name === 'task.changed') seen.push(event) })
  const id = idIn(await tasks.tools.create_task.run({ title: 'Plan the offsite' }, agent()) as string)
  await tasks.tools.update_task.run({ task: id, state: 'doing' }, agent())
  await taskService.addNote({ actor: mo, id, text: 'Book the train.' })
  await taskService.setState({ actor: mo, id, state: 'canceled' })
  assert.deepEqual(seen.map((event) => event.target), Array(4).fill({ type: 'task', id, agentId: 'ag_tkoneaaa' }))
})

test('reopening a task whose pull request is still open puts it back in review', async () => {
  const id = idIn(await tasks.tools.create_task.run({ title: 'Ship the export', pr: 'https://github.com/acme/app/pull/77' }, agent()) as string)
  await taskService.setState({ actor: mo, id, state: 'canceled' })
  const back = await taskService.setState({ actor: mo, id, state: 'todo' })
  assert.deepEqual([back.state, back.closedAt, back.activity.slice(-2).map((each) => each.state)], ['review', null, ['todo', 'review']])
})

test('a pull request opened through GitHub links to the one task in progress, or tells the agent to link it', async () => {
  const github = (text: string) => tasks.connectorResult!({ agentId: 'ag_tktwoaaa', kind: 'github', tool: 'create_pull_request', args: {}, text })
  assert.equal(await tasks.connectorResult!({ agentId: 'ag_tktwoaaa', kind: 'postgres', tool: 'query', args: {}, text: 'https://github.com/acme/app/pull/5' }), undefined)
  assert.match(await github('{"html_url":"https://github.com/acme/app/pull/5"}') ?? '', /#5 isn't on a task yet\. Pass https:\/\/github\.com\/acme\/app\/pull\/5 as pr to update_task/)
  const id = idIn(await tasks.tools.create_task.run({ title: 'Fix the flaky e2e job', state: 'doing' }, agent('ag_tktwoaaa')) as string)
  assert.equal(await github('{"html_url":"https://github.com/acme/app/pull/6","title":"Fix flaky e2e"}'), `OpenHut linked #6 to your task ${id} "Fix the flaky e2e job", now In review.`)
  assert.equal(await github('{"html_url":"https://github.com/acme/app/pull/6"}'), undefined)
  assert.equal(await github('{"message":"Validation Failed"}'), undefined)
})

test('Linear issues link to a task by hand or when the agent makes one, and reads refresh their title and state', async () => {
  assert.deepEqual(parseIssue('https://linear.app/Activepieces/issue/ap-123/fix-the-flaky-job'), { url: 'https://linear.app/activepieces/issue/AP-123', key: 'AP-123' })
  assert.throws(() => parseIssue('https://linear.app/activepieces/project/ci'), /isn't a Linear issue link/)
  assert.deepEqual(issueIn('{"identifier":"AP-7","title":"Ticket for Ziyad","status":{"name":"Todo"},"url":"https://linear.app/ap/issue/AP-7/ticket"}'), { url: 'https://linear.app/ap/issue/AP-7', key: 'AP-7', title: 'Ticket for Ziyad', state: 'Todo' })
  const id = idIn(await tasks.tools.create_task.run({ title: 'Hand Ziyad the onboarding fix', state: 'doing', issue: 'https://linear.app/ap/issue/AP-5' }, agent('ag_tktwoaaa')) as string)
  const linear = (tool: string, text: string) => tasks.connectorResult!({ agentId: 'ag_tktwoaaa', kind: 'linear', tool, args: {}, text })
  assert.equal(await linear('save_issue', '{"url":"https://linear.app/ap/issue/AP-7/ticket","title":"Ticket for Ziyad","status":"Todo"}'), `OpenHut linked AP-7 to your task ${id} "Hand Ziyad the onboarding fix".`)
  assert.equal(await linear('get_issue', '{"url":"https://linear.app/ap/issue/AP-7","title":"Ticket for Ziyad","status":"In Progress"}'), undefined)
  assert.equal(await linear('get_issue', 'https://linear.app/ap/issue/AP-99'), undefined)
  const detail = await taskService.detail({ actor: mo, id })
  assert.deepEqual(detail.issues, [{ url: 'https://linear.app/ap/issue/AP-5', key: 'AP-5', title: null, state: null }, { url: 'https://linear.app/ap/issue/AP-7', key: 'AP-7', title: 'Ticket for Ziyad', state: 'In Progress' }])
  assert.deepEqual(detail.activity.filter((each) => each.kind === 'issue').map((each) => each.text), ['AP-5', 'AP-7'])
  assert.match(await tasks.tools.list_tasks.run({}, agent('ag_tktwoaaa')) as string, /AP-5, AP-7/)
  await tasks.tools.update_task.run({ task: id, state: 'done' }, agent('ag_tktwoaaa'))
  assert.match(await linear('create_issue', '{"url":"https://linear.app/ap/issue/AP-8"}') ?? '', /AP-8 isn't on a task yet/)
  assert.match(await tasks.tools.update_task.run({ task: id, issue: 'https://linear.app/ap/issue/AP-8' }, agent('ag_tktwoaaa')) as string, /^Linked AP-8\./)
})

test('the agent merging or reading its pull request closes the task at once, without waiting for the poller', async () => {
  const github = (tool: string, args: Record<string, unknown>, text: string) => tasks.connectorResult!({ agentId: 'ag_tkoneaaa', kind: 'github', tool, args, text })
  const id = idIn(await tasks.tools.create_task.run({ title: 'Add Tasks to the changelog', pr: 'https://github.com/openhuthq/openhut/pull/782' }, agent()) as string)
  assert.equal(await github('merge_pull_request', { owner: 'openhuthq', repo: 'other', pullNumber: 782 }, '{"merged":true}'), undefined)
  assert.equal(await github('merge_pull_request', { owner: 'OpenHutHQ', repo: 'openhut', pullNumber: 782 }, '{"merged":true,"message":"Pull Request successfully merged"}'), `OpenHut moved your task ${id} "Add Tasks to the changelog" to Done.`)
  const done = await taskService.detail({ actor: mo, id })
  assert.deepEqual([done.state, done.prs[0]!.state, done.activity.at(-1)!.state], ['done', 'merged', 'done'])
  const other = idIn(await tasks.tools.create_task.run({ title: 'Fix the docs link', pr: 'https://github.com/openhuthq/openhut/pull/783' }, agent()) as string)
  assert.equal(await github('pull_request_read', { method: 'get' }, '{"html_url":"https://github.com/openhuthq/openhut/pull/783","state":"open","merged":false,"title":"Fix the docs link"}'), undefined)
  assert.equal(await github('pull_request_read', { method: 'get' }, '{"html_url":"https://github.com/openhuthq/openhut/pull/783","state":"closed","merged":true,"merged_at":"2026-11-29T22:24:58Z"}'), `OpenHut moved your task ${other} "Fix the docs link" to Done.`)
  assert.equal((await taskService.detail({ actor: mo, id: other })).prs[0]!.mergedAt, '2026-11-29T22:24:58.000Z')
})

test('each note reaches the agent as a message in the chat the task came from', async () => {
  const slack = { platform: 'slack', chat_id: 'C1', chat_type: 'group', chat_name: 'general' }
  const id = idIn(await tasks.tools.create_task.run({ title: 'Fix the Safari login redirect for real' }, { ...agent(), origin: slack }) as string)
  assert.equal((await taskService.detail({ actor: mo, id })).origin.label, '#general')
  await taskService.addNote({ actor: mo, id, text: 'Also check iPad.' })
  await taskService.addNote({ actor: mo, id, text: 'And iPhone "mini".' })
  const threadId = await threadService.placed({ platform: 'slack', chat_id: 'C1', chat_name: '' }) ?? ''
  const waiting = (await threadService.unanswered({ threadId, agentId: 'ag_tkoneaaa' })).map((each) => replyText(each.message.parts))
  assert.equal(waiting.length, 2, 'both notes wait in the Slack thread')
  assert.match(waiting[0]!, new RegExp(`On your task "Fix the Safari login redirect for real" \\(${id}\\): Mo added a note: "Also check iPad\\." Answer here and update the task\\.`))
  assert.match(waiting[1]!, /Mo added a note: "And iPhone \\"mini\\"\./)
})

test('the plugin is on, its tools clash with none, the PR line needs GitHub, and chips show titles', async () => {
  assert.ok(plugins().includes(tasks))
  assert.doesNotThrow(() => checked(plugins()))
  const ctx = (kinds: string[]) => ({ agent: { id: 'ag_tkoneaaa', name: 'Ops', instructions: '', slots: {}, net: 1, code_execution: false, web_browser: false }, gateway: '', token: '', channelKey: '', connections: kinds.map((kind) => ({ name: kind, kind })), secrets: [] }) as unknown as Parameters<NonNullable<typeof tasks.agent>>[0]
  assert.equal(tasks.agent(ctx([])).instructions, TASKS_PROMPT)
  assert.equal(tasks.agent(ctx(['github'])).instructions, `${TASKS_PROMPT}\n\n${PR_NOTE}`)
  assert.equal(tasks.agent(ctx(['github', 'linear'])).instructions, `${TASKS_PROMPT}\n\n${PR_NOTE}\n\n${ISSUE_NOTE}`)
  const since = Date.now()
  const id = idIn(await tasks.tools.create_task.run({ title: 'Rename the billing page' }, agent()) as string)
  assert.deepEqual(await taskChip({ agentId: 'ag_tkoneaaa', since }), { input: 'Rename the billing page' })
  await tasks.tools.update_task.run({ task: id, pr: 'https://github.com/acme/app/pull/812' }, agent())
  assert.deepEqual(await taskChip({ agentId: 'ag_tkoneaaa', since }), { label: 'Link a pull request', past: 'Linked #812', input: 'Rename the billing page' })
  assert.deepEqual(await taskChip({ agentId: 'ag_nobody', since }), {})
})

test('with no agent, the list holds every agent\'s tasks for everyone, filtered by state; agents list and read each other\'s', async () => {
  const one = idIn(await tasks.tools.create_task.run({ title: 'Audit the cron schedules' }, agent()) as string)
  const two = idIn(await tasks.tools.create_task.run({ title: 'Draft the pricing email' }, agent('ag_tktwoaaa')) as string)
  await tasks.tools.update_task.run({ task: two, state: 'doing' }, agent('ag_tktwoaaa'))
  const list = async (query: string, who = 'own') => (await app.inject({ url: `/api/tasks${query}`, headers: as(who) })).json().data as { id: string; state: string }[]
  const all = (await list('')).map((task) => task.id)
  assert.ok(all.includes(one) && all.includes(two))
  const doing = await list('?state=doing')
  assert.ok(doing.some((task) => task.id === two) && doing.every((task) => task.state === 'doing'))
  const both = await list('?state=doing&state=todo')
  assert.ok(both.some((task) => task.id === one) && both.every((task) => ['doing', 'todo'].includes(task.state)))
  assert.ok((await list('', 'out')).some((task) => task.id === two))
  const listed = await tasks.tools.list_tasks.run({}, agent()) as string
  assert.ok(listed.includes(`${one} · yours`) && listed.includes(`${two} · Growth`))
  const growth = await tasks.tools.list_tasks.run({ agent: 'growth' }, agent()) as string
  assert.ok(growth.includes(two) && !growth.includes(one))
  await assert.rejects(tasks.tools.list_tasks.run({ agent: 'Nobody' }, agent()), /No agent on your team is called Nobody/)
  assert.match(await tasks.tools.get_task.run({ task: two }, agent()) as string, /Draft the pricing email" · In progress · Growth/)
  await assert.rejects(tasks.tools.update_task.run({ task: two, state: 'done' }, agent()), /You have no task/)
  assert.equal((await app.inject({ url: '/api/tasks?state=lost', headers: as('own') })).statusCode, 400)
})
