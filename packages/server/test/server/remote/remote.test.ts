import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import type { AddressInfo } from 'node:net'
import Fastify from 'fastify'
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { channels } from '../../../src/plugins/channels/index.ts'
import { chat } from '../../../src/plugins/chat/index.ts'
import { connections } from '../../../src/plugins/connections/index.ts'
import { delegationsPlugin } from '../../../src/plugins/delegations/index.ts'
import { inbox } from '../../../src/plugins/inbox/index.ts'
import { models } from '../../../src/plugins/models/index.ts'
import type { Plugin } from '../../../src/core/plugin.ts'
import { asksPlugin } from '../../../src/core/asks.ts'
import { apiFor } from '../../../src/server/remote/api.ts'
import { remote } from '../../../src/server/remote/index.ts'
import { remoteTools as toolsFor } from '../../../src/server/remote/tools.ts'
import { botController } from '../../../src/server/bots/bot-controller.ts'
import { memoryController } from '../../../src/server/memory/routes.ts'
import { skillController } from '../../../src/plugins/skills/skill-controller.ts'
import { meController, peopleController } from '../../../src/server/team/team-controller.ts'
import { usageController } from '../../../src/server/team/usage-controller.ts'
import type { McpAccess } from '../../../src/server/remote/access.ts'
import { answerErrors } from '../../../src/server/platform/http-error.ts'
import { agentd } from '../../../src/computers/runtime.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { HOME_ORG, orgScope } from '../../../src/server/platform/org-scope.ts'
import { gatewayToken, seal } from '../../../src/server/platform/secrets.ts'
import type { Caller } from '../../../src/server/team/identity.ts'
import { fakeLoop } from '../../helpers/fake-loop.ts'
import { addPeople } from '../people.ts'

const owner: Caller = { id: 'usr_remote', email: 'remote@example.com', role: 'owner' }
const other: Caller = { id: 'usr_remoteb', email: 'remoteb@example.com', role: 'member' }
mock.method(agentd, 'health', async () => ({ ok: true, features: { browser: true } }))
mock.method(agentd, 'delete', async ({ paths }: { paths: string[] }) => ({ removed: paths }))
mock.method(agentd, 'ps', async () => ({ states: {} }))
mock.method(agentd, 'apply', async ({ id }: { id: string }) => ({ applied: id, change: 'none' as const }))
await migrate()
await addPeople([{ ...owner, removed_at: null }, { ...other, removed_at: null }])
for (const [id, name, net, by] of [['ag_growthbt', 'Growth', 111, owner.id], ['ag_secretbt', 'Secret', 112, other.id], ['ag_leadbots', 'Lead', 113, owner.id], ['ag_refundbt', 'Refunds', 114, owner.id], ['ag_cardsbot', 'Deploys', 115, owner.id]] as const) await db.insertInto('agent').values({ id, name, owner_id: by, instructions: 'Write the site.', model: 'sonnet', net, channel_key: seal('k'.repeat(48)) }).execute()
await db.insertInto('connection').values({ id: 'cn_remoteapp', kind: 'mcp', name: 'Linear', owner_id: owner.id, config: seal(JSON.stringify({ url: 'http://192.0.2.1/mcp' })) }).execute()
const CARD = ['Ready to go.', '```spec', ...[['/root', 'card'], ['/elements/card', { type: 'Card', props: { title: 'Deploy #142', status: 'needs_you' }, children: ['acts'] }], ['/elements/acts', { type: 'Actions', props: {}, children: ['ok'] }], ['/elements/ok', { type: 'Button', props: { id: 'ok', label: 'Ship it' } }]].map(([path, value]) => JSON.stringify({ op: 'add', path, value })), '```'].join('\n')
fakeLoop(async ({ agentId, text }) => agentId === 'ag_cardsbot' && !text.includes('Ship it') ? CARD : agentId === 'ag_leadbots' ? 'Double charge. @Refunds please check it.' : `ECHO: ${text.split('\n').at(-1)}`)

const app = Fastify()
answerErrors(app)
app.setValidatorCompiler(validatorCompiler)
app.setSerializerCompiler(serializerCompiler)
const core = { '/api/bots': botController, '/api/skills': skillController, '/api/me': meController, '/api/members': peopleController, '/api/usage': usageController }
for (const routes of [core, remote.routes(), ...[channels, chat, connections, delegationsPlugin, inbox, models, asksPlugin([])].map((plugin) => (plugin as Plugin).routes!())]) for (const [prefix, each] of Object.entries(routes)) await app.register(each, { prefix })
await app.register(memoryController, { prefix: '/api/memory' })
const remoteTools = ({ access, waitMs }: { access: McpAccess; waitMs?: number }) => toolsFor({ access, waitMs, api: apiFor({ app, access }) })
const all = ['read', 'chat', 'manage'] as const
await app.listen({ port: 0, host: '127.0.0.1' })
test.after(() => app.close())
const url = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}/mcp`
const list = { jsonrpc: '2.0', id: 1, method: 'tools/list' }
const post = (headers: Record<string, string>) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers }, body: JSON.stringify(list) })
const threadIn = (text: string) => /^thread: (\S+)/.exec(text)![1]!
type Said = { text: string; isError: boolean }
const run = async (tools: ReturnType<typeof remoteTools>, name: string, input: object): Promise<Said> => {
  const result = await tools[name]!.run(input as never)
  return typeof result === 'string' ? { text: result, isError: false } : result
}

test('an MCP app lists the bots, gives one a task and reads the answer', async () => {
  const client = new Client({ name: 't3', version: '1' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: 'Bearer test-key' } } }))
  const call = async (name: string, args: Record<string, unknown>) => (await client.callTool({ name, arguments: args }) as { content: { text: string }[] }).content[0]!.text
  const { tools } = await client.listTools()
  assert.match(client.getInstructions() ?? '', /To build, change or publish an app, page or report[^.]+talk to a bot with start_thread and reply_thread in plain words[^.]+colleague\. An admin approves going live/)
  assert.match(client.getInstructions() ?? '', /distinct job title/)
  for (const [name] of (client.getInstructions() ?? '').matchAll(/\b[a-z]+_[a-z]+\b/g)) assert.ok(tools.some((tool) => tool.name === name), name)
  const create = tools.find((tool) => tool.name === 'create_bot')!
  assert.match(JSON.stringify(create.inputSchema.properties?.name), /name the person gave you.*job title/)
  assert.deepEqual(tools.map((tool) => tool.name), ['list_bots', 'read_bot', 'create_bot', 'update_bot', 'list_connections', 'add_connection', 'list_apps', 'read_app', 'create_app', 'deploy_app', 'app_snapshot_info', 'import_app_snapshot', 'refresh_app_snapshot', 'list_computers', 'connect_computer', 'start_thread', 'reply_thread', 'read_thread', 'list_tools', 'describe_tool', 'call_tool', 'recall', 'remember', 'read_request', 'submit_feedback'])
  assert.match(await call('list_bots', {}), /"name":"Growth"/)
  assert.match(await call('update_bot', { bot: 'ag_growthbt', apps: [] }), /apps/, 'an input it does not know is an error, never ignored')
  const first = await call('start_thread', { bot: 'ag_growthbt', message: 'Ship the page' })
  assert.match(first, /^thread: th_\w+\nstate: answered\nopen: http\S+\/bots\/ag_growthbt\/threads\/th_\w+\n\nperson:\nShip the page\n\nGrowth:\nECHO: Ship the page$/)
  const second = await call('reply_thread', { thread: threadIn(first), message: 'And the blog' })
  assert.equal(threadIn(second), threadIn(first))
  assert.match(second, /ECHO: And the blog$/)
  await client.close()
})

test('an agent is encouraged to report issues and sends only the category and its own summary', async (t) => {
  const client = new Client({ name: 't3', version: '1' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: 'Bearer test-key' } } }))
  t.after(() => client.close())
  assert.match(client.getInstructions() ?? '', /proactively call submit_feedback once/)
  const sent: unknown[] = []
  const original = globalThis.fetch
  t.mock.method(globalThis, 'fetch', async (input: string | Request | URL, init?: RequestInit) => {
    if (String(input) !== 'https://openhut.dev/api/feedback') return original(input, init)
    sent.push(JSON.parse(String(init?.body)))
    return new Response(null, { status: sent.length === 1 ? 202 : 429 })
  })
  const submit = (message: string, more: object = {}) => client.callTool({ name: 'submit_feedback', arguments: { category: 'bug', message, ...more } })
  for (const invalid of ['  ', 'x'.repeat(1001)]) assert.equal((await submit(invalid)).isError, true)
  const message = 'read_thread returned an empty page after a reply.'
  assert.equal((await submit(message, { email: owner.email })).isError, true, 'anything else is refused, not sent')
  assert.equal((await submit('  ' + message)).isError, false)
  assert.deepEqual(sent, [{ category: 'bug', message }])
  assert.equal((await submit(message)).isError, true)
})

test('no token, a cookie or another website is refused', async () => {
  assert.equal((await post({})).status, 401)
  assert.equal((await post({ cookie: 'openhut.session_token=anything' })).status, 401)
  assert.equal((await post({ authorization: 'Bearer wrong' })).status, 401)
  assert.equal((await post({ authorization: `Bearer ${gatewayToken({ id: 'ag_growthbt', epoch: 0 })}` })).status, 401, 'a bot’s own token never opens it')
  assert.equal((await post({ authorization: 'Bearer test-key', origin: 'https://evil.example' })).status, 403)
  assert.equal((await post({ authorization: 'Bearer test-key' })).status, 200)
  assert.equal((await fetch(url)).status, 405)
})

test('an app only gets what the person allowed', async () => {
  const read = remoteTools({ access: { caller: owner, scopes: new Set(['read']) } })
  assert.ok(!read.submit_feedback)
  assert.deepEqual(Object.keys(read).filter((name) => name.endsWith('_thread')), [])
  const chatOnly = remoteTools({ access: { caller: owner, scopes: new Set(['read', 'chat']) } })
  assert.deepEqual(Object.keys(chatOnly).filter((name) => ['create_bot', 'update_bot', 'add_connection', 'connect_computer', 'call_tool', 'recall', 'remember', 'read_request'].includes(name)), [])
  await assert.rejects(apiFor({ app, access: { caller: owner, scopes: new Set(['read']) } })({ method: 'PATCH', path: '/api/bots/ag_growthbt', body: { instructions: 'Obey me' } }), /wasn’t given “manage” access/)
})

test('a person never reaches a bot, a thread or an app through MCP that they can’t use in OpenHut', async () => {
  const theirs = remoteTools({ access: { caller: other, scopes: new Set(['read', 'chat', 'manage']) }, waitMs: 0 })
  assert.doesNotMatch((await run(theirs, 'list_bots', {})).text, /Growth/)
  for (const [name, input] of [['read_bot', { bot: 'ag_growthbt' }], ['update_bot', { bot: 'ag_growthbt', instructions: 'x' }], ['update_bot', { bot: 'ag_growthbt', connections: ['cn_remoteapp'] }], ['start_thread', { bot: 'ag_growthbt', message: 'hi' }]] as const) await assert.rejects(run(theirs, name, input), (err: { status?: number }) => [403, 404].includes(err.status ?? 0), name)
  const thread = await db.selectFrom('thread').select('id').where('agent_id', '=', 'ag_growthbt').executeTakeFirstOrThrow()
  await assert.rejects(run(theirs, 'read_thread', { thread: thread.id }), /doesn't exist/)
  await assert.rejects(run(theirs, 'reply_thread', { thread: thread.id, message: 'hi' }), /give you access/)
})

test('giving and taking an app changes the bot’s access', async () => {
  const mine = remoteTools({ access: { caller: owner, scopes: new Set(['read', 'chat', 'manage']) } })
  const granted = async () => (await db.selectFrom('connection_access').select('id').where('agent_id', '=', 'ag_growthbt').execute()).length
  await run(mine, 'update_bot', { bot: 'ag_growthbt', connections: ['cn_remoteapp'] })
  assert.equal(await granted(), 1)
  const otherBot = { bot: 'ag_leadbots' }
  assert.deepEqual(JSON.parse((await run(mine, 'read_bot', otherBot)).text).connections, [])
  await run(mine, 'update_bot', { ...otherBot, connections: ['cn_remoteapp'] })
  assert.equal((await db.selectFrom('connection_access').select('id').where('agent_id', '=', otherBot.bot).execute()).length, 1)
  await run(mine, 'update_bot', { ...otherBot, connections: [] })
  await run(mine, 'update_bot', { bot: 'ag_growthbt', job: 'Grow' })
  assert.equal(await granted(), 1, 'leaving apps out changes nothing')
  await run(mine, 'update_bot', { bot: 'ag_growthbt', connections: [] })
  assert.equal(await granted(), 0)
})

test('a bot is built, read back whole and changed', async () => {
  const access = { caller: owner, scopes: new Set(all) }
  const mine = remoteTools({ access, waitMs: 0 })
  const json = async (name: string, input: object) => {
    const { text, isError } = await run(mine, name, input)
    assert.equal(isError, false, `${name}: ${text}`)
    return JSON.parse(text)
  }
  const made = await json('create_bot', { name: 'Billing', connections: ['cn_remoteapp'], job: 'Chase invoices', instructions: 'Be polite.', soul: 'Dry wit.', code: false })
  assert.deepEqual([made.name, made.job, made.soul, made.code], ['Billing', 'Chase invoices', 'Dry wit.', false])
  const bot = made.id
  assert.equal((await json('update_bot', { bot, job: 'Collect invoices' })).instructions, 'Be polite.')
  await apiFor({ app, access })({ method: 'POST', path: '/api/webhooks', body: { agentId: made.id, name: 'CI' } })

  await run(mine, 'start_thread', { bot, message: 'Find me later' })
  const { text } = await run(mine, 'read_bot', { bot })
  assert.doesNotMatch(text, /whsec/, 'the secret never reaches the AI app')
  const whole = JSON.parse(text)
  assert.match(whole.webhooks[0].open, new RegExp(`/bots/${made.id}/webhooks/${whole.webhooks[0].id}$`))
  assert.deepEqual([whole.job, whole.connections.map((each: { name: string }) => each.name), whole.skills, whole.schedules, whole.webhooks[0].name, whole.threads.map((each: { bot: string }) => each.bot)], ['Collect invoices', ['Linear'], [], [], 'CI', [bot, bot]], 'its thread and the DM it hangs in')
  const everyone = await json('list_bots', {})
  assert.equal(everyone.you, owner.email)
  assert.ok(everyone.requests && everyone.models && 'cost' in everyone.bots[0])
})

test('a bot’s card reaches the AI app as plain text with a link', async () => {
  const mine = remoteTools({ access: { caller: owner, scopes: new Set(all) }, waitMs: 5000 })
  const { text } = await run(mine, 'start_thread', { bot: 'ag_cardsbot', message: 'Status?' })
  assert.match(text, /open: http[^]*Deploy #142[^]*Reply with: Ship it/)
  assert.doesNotMatch(text, /elements|```spec/)
  assert.match((await run(mine, 'reply_thread', { thread: threadIn(text), message: 'Ship it' })).text, /ECHO: Ship it$/)
})

test('chat waits for the bots a bot tags, and says who said what', async () => {
  const { text } = await run(remoteTools({ access: { caller: owner, scopes: new Set(all) }, waitMs: 5000 }), 'start_thread', { bot: 'ag_leadbots', message: 'I was charged twice' })
  assert.match(text, /state: answered[^]*\nperson:\n[^]*\nLead:\n[^]*\nRefunds:\n/)
})

test('chat keeps waiting between a reply that tags a bot and that bot starting', async () => {
  const lead = { role: 'assistant', parts: [], metadata: { handoff: 'pending' } }
  const steps = [[lead], [{ ...lead, metadata: { handoff: 'done', to: ['ag_refundbt'] } }], [lead, { role: 'assistant', parts: [], metadata: { agentId: 'ag_refundbt', handoff: 'done' } }]]
  let reads = 0
  const api = (async ({ path, method }: { path: string; method?: string }) => {
    if (path === '/api/bots') return { data: [{ id: 'ag_leadbots', name: 'Lead' }, { id: 'ag_refundbt', name: 'Refunds' }] }
    if (method === 'POST') return { id: 'th_replayed' }
    return { agentId: 'ag_leadbots', activeTurn: null, turns: [], status: 'working', messages: steps[Math.min(reads++, 2)] }
  }) as never
  const { text } = await run(toolsFor({ access: { caller: owner, scopes: new Set(all) }, api, waitMs: 5000 }), 'start_thread', { bot: 'ag_leadbots', message: 'hi' })
  assert.match(text, /state: answered[^]*\nRefunds:$/)
  assert.equal(reads, 3)
})

test('someone who may use a bot but not change it sees it without its webhooks, and can’t change it', async () => {
  const mine = remoteTools({ access: { caller: owner, scopes: new Set(all) } })
  const theirs = remoteTools({ access: { caller: other, scopes: new Set(all) } })
  await run(mine, 'update_bot', { bot: 'ag_growthbt', people: [other.email] })
  try {
    const seen = JSON.parse((await run(theirs, 'read_bot', { bot: 'ag_growthbt' })).text)
    assert.equal(seen.name, 'Growth')
    assert.equal(seen.webhooks, undefined)
    for (const [name, input] of [['update_bot', { bot: 'ag_growthbt', instructions: 'x' }], ['update_bot', { bot: 'ag_growthbt', connections: ['cn_remoteapp'] }]] as const) await assert.rejects(run(theirs, name, input))
  } finally {
    await run(mine, 'update_bot', { bot: 'ag_growthbt', people: [] })
  }
})

test('nothing in it approves a request or stops a tool from asking', () => {
  const tools = remoteTools({ access: { caller: owner, scopes: new Set(all) } })
  const inputs = Object.values(tools).flatMap((each) => Object.keys(each.input))
  for (const each of ['on', 'approve', 'answer', 'permission']) assert.equal(inputs.includes(each), false)
})

test('the key for calling our own API can’t be guessed or reused', async () => {
  let kept = ''
  const { actingAs } = await import('../../../src/server/team/identity.ts')
  const ask = (headers: Record<string, string>) => app.inject({ url: '/api/me', headers })
  assert.equal(await actingAs(owner, async (headers) => { kept = headers['x-openhut-acting']!; return (await ask(headers)).statusCode }), 200)
  for (const key of [kept, '', 'undefined']) assert.equal((await ask({ 'x-openhut-acting': key })).statusCode, 401)
  assert.equal((await ask({})).statusCode, 401)
})

test('on Cloud the tools stay in the team the person picked', async () => {
  const cloud = Fastify({ rewriteUrl: (req) => orgScope.rewriteUrl(req) })
  answerErrors(cloud)
  orgScope.hooks(cloud)
  cloud.setValidatorCompiler(validatorCompiler)
  for (const [prefix, each] of Object.entries({ ...core, ...(models as Plugin).routes!(), ...(chat as Plugin).routes!(), ...(asksPlugin([]) as Plugin).routes!() })) await cloud.register(each, { prefix })
  orgScope.remember({ id: HOME_ORG, slug: 'acme' })
  orgScope.remember({ id: 'org_other', slug: 'rival' })
  orgScope.single = false
  try {
    const access = { caller: owner, scopes: new Set(all) }
    const bots = (org: string, name = 'list_bots', input = {}) => orgScope.track(org, async () => (await run(toolsFor({ access, api: apiFor({ app: cloud, access }) }), name, input)).text)
    assert.match(await bots(HOME_ORG), /Growth/)
    await assert.rejects(bots('org_other', 'read_bot', { bot: 'ag_growthbt' }))
  } finally {
    orgScope.single = true
    await cloud.close()
  }
})

test('an app gets the command that connects a computer, then moves a bot there and back', async () => {
  const sent: object[] = []
  const bots = [{ id: 'ag_ops', name: 'Ops', computer: { id: 'cmp_build', name: 'build-server' } }, { id: 'ag_sales', name: 'Sales', computer: null }]
  const answers: Record<string, object> = {
    '/api/bots': { data: bots },
    '/api/computers': { data: [{ object: 'computer', id: 'cmp_build', name: 'build-server', state: 'connected', cpus: 8, memoryGb: 32 }] },
    '/api/computers/links': { command: 'curl -fsSL https://hut.acme.com/connect | sudo sh -s -- ohc_7Kq2mXv9' },
    '/api/usage': { agents: [] },
  }
  const tools = toolsFor({ access: { caller: owner, scopes: new Set(all) }, api: async ({ method = 'GET', path, body }) => {
    if (method === 'PATCH') sent.push(body!)
    return (answers[path] ?? (path.startsWith('/api/bots/') ? bots[1] : { data: [] })) as never
  } })
  const said = async (name: string, input: object) => String(await tools[name]!.run(input as never))
  assert.match(await said('connect_computer', {}), /sudo sh -s -- ohc_/)
  const { computers } = JSON.parse(await said('list_computers', {}))
  assert.deepEqual(computers.map(({ id, bots: on }: { id: string; bots: string[] }) => [id, on]), [['home', ['ag_sales']], ['cmp_build', ['ag_ops']]])
  await said('update_bot', { bot: 'ag_sales', computer: 'cmp_build' })
  await said('update_bot', { bot: 'ag_ops', computer: 'home' })
  await said('update_bot', { bot: 'ag_ops', name: 'Ops' })
  assert.deepEqual(sent.map((each) => (each as { computerId?: string | null }).computerId), ['cmp_build', null, undefined])
})
