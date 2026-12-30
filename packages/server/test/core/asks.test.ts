import { botTools, type ToolCall } from '../helpers/bot-tools.ts'
import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { appWakes } from '../plugins/chat/app-wakes.ts'
import { asks, asksPlugin } from '../../src/core/asks.ts'
import { defineAsk } from '../../src/core/plugin.ts'
import * as z from 'zod'
import { db, migrate } from '../../src/server/platform/db.ts'
import { seal } from '../../src/server/platform/secrets.ts'
import { fakeAgentd, refresh, signIn } from '../server/bots/signed-in.ts'
import { connectionAuthorizationService } from '../../src/plugins/connections/connection-authorization-service.ts'
import { connectionService } from '../../src/plugins/connections/connection-service.ts'
import { mcp } from '../../src/server/integrations/mcp/mcp.ts'
import { permissions } from '../../src/server/permissions/permissions.ts'
import { activity } from '../../src/server/gateway/activity.ts'
import { threadService } from '../../src/server/threads/thread-service.ts'
import { botService } from '../../src/server/bots/bot-service.ts'
import { config } from '../../src/server/platform/config.ts'
import { ownTools } from '../../src/core/skills.ts'
import { addPeople } from '../server/people.ts'

config.quietMs = 1000

const agentd = fakeAgentd()
await migrate()
await addPeople({ id: 'usr_chgowner', email: 'chg@example.com', role: 'owner', removed_at: null })
await db.insertInto('agent').values({ id: 'ag_chgagent', name: 'Dev', owner_id: 'usr_chgowner', instructions: '#', model: 'claude:sonnet', net: 73, channel_key: seal('k'.repeat(48)), awake: false }).execute()
await db.insertInto('channel').values({ id: 'ch_chgteleg', agent_id: 'ag_chgagent', kind: 'telegram', status: 'connected', account: '@chg_bot', owner_address: '15550002222', open: false, allowed: '', secrets: '' }).execute()

signIn({ email: 'chg@example.com' })
await refresh()
const owner = { id: 'usr_chgowner', email: 'chg@example.com', role: 'owner' as const }
const { told, settled } = appWakes()

const client = await botTools('ag_chgagent')
const app = { platform: 'api_server', chat_id: 'openhut-chgsession' }
const textOf = (result: ToolCall) => (result.content as { text: string }[])[0].text
const idIn = (text: string) => /ask_[a-z0-9]+/.exec(text)?.[0] ?? ''

test.afterEach(async () => {
  const open = await db.selectFrom('ask').select('id').where('agent_id', '=', 'ag_chgagent').where('status', '=', 'open').execute()
  for (const { id } of open) await asks.decline({ actor: owner, id })
  await settled()
})

test('self with no arguments shows the bot its name, instructions and channels', async () => {
  const self = JSON.parse(textOf(await client.callTool({ name: 'self', arguments: {} })))
  assert.equal(self.name, 'Dev')
  assert.deepEqual(self.channels.map((channel: { id: string }) => channel.id), ['ch_chgteleg'])
})

test('every ask needs a short description for the owner: missing or too long is an error the bot can fix, and the ask carries it', async () => {
  const missing = await client.callTool({ name: 'channel', arguments: { id: 'ch_chgteleg', open: true, origin: app } })
  assert.equal(missing.isError, true)
  assert.match(textOf(missing), /description/)
  const long = await client.callTool({ name: 'channel', arguments: { description: 'x'.repeat(121), id: 'ch_chgteleg', open: true, origin: app } })
  assert.equal(long.isError, true)
  assert.match(textOf(long), /under 120 characters/)
  await assert.rejects(asks.create({ botId: 'ag_chgagent', kind: 'update_self', input: { name: 'Ops' }, description: '', origin: app }), /Add a description/)
  const id = idIn(textOf(await client.callTool({ name: 'channel', arguments: { description: 'Let the team in', id: 'ch_chgteleg', open: true, origin: app } })))
  const shown = await asks.get({ actor: owner, id })
  assert.deepEqual([shown.description, shown.threadId], ['Let the team in', 'ag_chgagent'])
  await db.deleteFrom('ask').where('id', '=', id).execute()
})

test('a rename waits for approval, the owner edits it, and the decision goes back to the chat it came from', async () => {
  await assert.rejects(asks.create({ botId: 'ag_chgagent', kind: 'update_self', input: { name: 'Ops' }, description: 'Clearer name.', origin: undefined }), /chat you're in/)
  const asked = await asks.create({ botId: 'ag_chgagent', kind: 'update_self', input: { name: 'Ops' }, description: 'Clearer name.', origin: app })
  assert.match(asked, /^Asked for approval \(ask_[a-z0-9]+\): Rename to Ops\. Nothing has changed yet\./)
  const id = idIn(asked)
  assert.equal((await db.selectFrom('agent').select('name').where('id', '=', 'ag_chgagent').executeTakeFirstOrThrow()).name, 'Dev')
  assert.deepEqual(await asks.inChat({ botId: 'ag_chgagent', since: new Date(Date.now() - 60_000) }), [id])

  const approved = await asks.approve({ actor: owner, id, answer: { name: 'Ops Bot' } })
  assert.equal(approved.status, 'done')
  assert.equal(approved.title, 'Renamed to Ops Bot')
  assert.equal((await db.selectFrom('agent').select('name').where('id', '=', 'ag_chgagent').executeTakeFirstOrThrow()).name, 'Ops Bot')
  await settled()
  assert.deepEqual(told.map((each) => each.agentId), ['ag_chgagent'])
  assert.match(told[0].text, /^Your owner answered your ask:\n- Approved and done: Renamed to Ops Bot\./)
  assert.equal((await asks.approve({ actor: owner, id, answer: { name: 'Other' } })).title, 'Renamed to Ops Bot', 'approving an answered ask returns it as it is')
})

test('nobody is waited for while an approved ask runs, and it waits again if that fails', async (t) => {
  const waits = async () => {
    const thread = (await threadService.list({ actor: owner, agentId: 'ag_chgagent' })).find((each) => each.id === 'ag_chgagent')
    return [thread?.waiting ?? false, (await asks.waitingBots({ actor: owner })).has('ag_chgagent')]
  }
  const id = idIn(await asks.create({ botId: 'ag_chgagent', kind: 'update_self', input: { name: 'Slow' }, description: 'Clearer name.', origin: { platform: 'api_server', chat_id: 'ag_chgagent' } }))
  assert.deepEqual(await waits(), [true, true])
  let fail = (_error: Error): void => undefined
  t.mock.method(botService, 'update', () => new Promise((_resolve, reject) => { fail = reject }))
  const done = asks.approve({ actor: owner, id }).catch((error: Error) => error.message)
  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.deepEqual(await waits(), [false, false])
  fail(new Error('It broke'))
  assert.equal(await done, 'It broke')
  assert.deepEqual(await waits(), [true, true])
})

test('one ask reads alone, with whether the caller may answer it', async () => {
  const id = idIn(await asks.create({ botId: 'ag_chgagent', kind: 'update_self', input: { name: 'Ops' }, description: 'Clearer name.', origin: app }))
  const one = await asks.view({ actor: owner, id })
  assert.deepEqual([one.id, one.yours], [id, true])
  await assert.rejects(asks.view({ actor: owner, id: 'ask_missing' }), /doesn't exist/)
})

test('a bot can\'t ask about a channel that isn\'t its own, or add Slack', async () => {
  const other = await client.callTool({ name: 'channel', arguments: { description: 'Needed for the job', id: 'ch_notmine1', remove: true, origin: app } })
  assert.equal(other.isError, true)
  assert.match(textOf(other), /You have no channel ch_notmine1/)
  const slack = await client.callTool({ name: 'channel', arguments: { description: 'Needed for the job', kind: 'slack', ownerAddress: 'x', open: false, origin: app } })
  assert.equal(slack.isError, true)
})

test('a bot can ask for Discord with its bot token, and the token stays out of the summary', async () => {
  const token = 'fake-discord-bot-token-aaaa.bbbbbb.fake-discord-bot-token-cccc'
  const asked = await client.callTool({ name: 'channel', arguments: { description: 'The team lives on Discord', kind: 'discord', botToken: token, allowed: ['123456789012345678'], origin: app } })
  assert.notEqual(asked.isError, true)
  const row = await db.selectFrom('ask').select(['title', 'input']).where('kind', '=', 'add_channel').orderBy('created_at', 'desc').executeTakeFirstOrThrow()
  assert.equal(row.title, 'Add Discord')
  assert.doesNotMatch(row.title, /fake-discord/)
  const noChannels = await client.callTool({ name: 'channel', arguments: { description: 'Needed for the job', kind: 'discord', botToken: token, origin: app } })
  assert.notEqual(noChannels.isError, true, 'the owner picks its channels in OpenHut')
})

test('approving again after a crash is safe: a channel already removed counts as done, and the bot can\'t ask to add one it has', async () => {
  const twice = await client.callTool({ name: 'channel', arguments: { description: 'Needed for the job', kind: 'telegram', botToken: '7381920465:AAHk2QxxxxxxxxxxxxxxxxxxxxxxxxxxXx9Lw', ownerAddress: '15550002222', open: false, origin: app } })
  assert.equal(twice.isError, true)
  assert.match(textOf(twice), /already have Telegram/)
  const asked = textOf(await client.callTool({ name: 'channel', arguments: { description: 'Not used.', id: 'ch_chgteleg', remove: true, origin: app } }))
  const id = idIn(asked)
  await db.deleteFrom('channel').where('id', '=', 'ch_chgteleg').execute()
  assert.equal((await asks.approve({ actor: owner, id })).status, 'done')
})

const DIGITALOCEAN = { description: 'To watch prod-db.', kind: 'mcp', name: 'DigitalOcean', url: 'https://mcp.digitalocean.com/mcp', token: 'DigitalOcean token', guide: 'Make a read and write token.', link: 'https://cloud.digitalocean.com/account/api/tokens', permissions: { read: 'allow', update: 'ask', delete: 'deny' } }
const DO_TOOLS = [
  { name: 'db-cluster-get', description: 'Get a cluster', schema: {}, annotations: { readOnlyHint: true } },
  { name: 'db-cluster-resize', description: 'Resize a cluster', schema: {}, annotations: { readOnlyHint: false } },
  { name: 'db-cluster-delete', description: 'Delete a cluster', schema: {}, annotations: { destructiveHint: true } },
]

test('add_connection with a token: the owner pastes it, OpenHut connects and grants the asking bot with the permissions picked, and the bot never sees the token', async () => {
  const secret = 'dop_v1_fakeTokenThatMustStayHidden0123456789'
  const probes: unknown[] = []
  mock.method(mcp, 'probe', async (target: unknown) => { probes.push(target); return DO_TOOLS.length })
  mock.method(connectionService, 'specs', async () => DO_TOOLS)
  const asked = await client.callTool({ name: 'connect', arguments: { ...DIGITALOCEAN, origin: app } })
  assert.notEqual(asked.isError, true)
  const id = idIn(textOf(asked))
  assert.match(textOf(asked), /Connect DigitalOcean/)
  const open = await asks.get({ actor: owner, id })
  assert.deepEqual(Object.keys((open.form as { properties: object }).properties), ['connectionId', 'fields', 'permissions'])
  await assert.rejects(asks.approve({ actor: owner, id, answer: {} }), /Pick a connection or fill in its fields/)
  await assert.rejects(asks.approve({ actor: owner, id, answer: { fields: { token: 'has space' } } }), /no spaces/)
  const approved = await asks.approve({ actor: owner, id, answer: { fields: { token: ` ${secret} ` }, permissions: { read: 'allow', update: 'deny', delete: 'deny' } } })
  assert.equal(approved.status, 'done')
  assert.deepEqual(probes, [{ url: DIGITALOCEAN.url, headers: { Authorization: `Bearer ${secret}` } }])
  const connection = await db.selectFrom('connection').select(['id', 'kind', 'config']).where('name', '=', 'DigitalOcean').executeTakeFirstOrThrow()
  assert.equal(connection.kind, 'mcp')
  assert.doesNotMatch(connection.config, new RegExp(secret))
  assert.ok((await connectionService.reachable({ bot: { id: 'ag_chgagent', owner_id: 'usr_chgowner' } })).some((each) => each.id === connection.id))
  const states = await permissions.list({ botId: 'ag_chgagent', connectionId: connection.id, tools: DO_TOOLS })
  assert.deepEqual(states.map((each) => [each.name, each.permission]), [['db-cluster-get', 'allow'], ['db-cluster-resize', 'ask'], ['db-cluster-delete', 'ask']])
  await settled()
  const row = await db.selectFrom('ask').select(['input', 'title', 'reply']).where('id', '=', id).executeTakeFirstOrThrow()
  for (const text of [row.input, row.title, row.reply ?? '', JSON.stringify(approved), ...told.map((each) => each.text)]) assert.doesNotMatch(text, new RegExp(secret))
  assert.match(told.at(-1)?.text ?? '', new RegExp(`Approved and done: Connect DigitalOcean for [^.]+\\. You can use DigitalOcean now \\(${connection.id}\\)`))
  mock.restoreAll()
})

test('add_connection with a connection that already exists grants it without a second step, and refuses one of another kind', async () => {
  await db.insertInto('connection').values([
    { id: 'cn_existpg1', kind: 'postgres', name: 'Prod DB', owner_id: 'usr_chgowner', config: seal('{}') },
    { id: 'cn_existln1', kind: 'linear', name: 'Linear', owner_id: 'usr_chgowner', config: seal('{}') },
  ]).execute()
  const id = idIn(textOf(await client.callTool({ name: 'connect', arguments: { description: 'To watch slow queries.', kind: 'postgres', origin: app } })))
  await assert.rejects(asks.approve({ actor: owner, id, answer: { connectionId: 'cn_existln1' } }), /Linear isn't a Postgres connection/)
  assert.equal((await asks.approve({ actor: owner, id, answer: { connectionId: 'cn_existpg1', permissions: { read: 'allow' } } })).status, 'done')
  assert.ok((await botService.listGrants({ botId: 'ag_chgagent' })).some((grant) => grant.connectionId === 'cn_existpg1'))
})

test('add_connection by sign-in: the callback approves the ask for the owner, so the bot gets the new connection with the permissions picked before the sign-in', async () => {
  mock.method(mcp, 'beginSignIn', async () => ({ authorizationUrl: 'https://tracker.example.com/authorize', flow: {} }))
  mock.method(mcp, 'finishSignIn', async () => ({ tokens: { access_token: 'at', token_type: 'Bearer' } }))
  mock.method(connectionService, 'listTools', async () => [])
  mock.method(connectionService, 'specs', async () => DO_TOOLS)
  const id = idIn(textOf(await client.callTool({ name: 'connect', arguments: { description: 'To file issues.', kind: 'mcp', name: 'Tracker', url: 'https://tracker.example.com/mcp', origin: app } })))
  await assert.rejects(connectionAuthorizationService.create({ actor: owner, kind: 'mcp', url: 'https://tracker.example.com/mcp', askId: idIn(await asks.create({ botId: 'ag_chgagent', kind: 'add_webhook', input: { name: 'Not a connect' }, description: 'Needed for the job', origin: app })) }), /isn't for adding a connection/)
  const started = await connectionAuthorizationService.create({ actor: owner, kind: 'mcp', name: 'Tracker', url: 'https://tracker.example.com/mcp', askId: id, permissions: { read: 'allow', update: 'ask' } })
  assert.equal((await asks.get({ actor: owner, id })).status, 'open')
  const done = await connectionAuthorizationService.finish({ state: started.id, code: 'good' })
  assert.equal(done.error, undefined)
  assert.equal((await asks.get({ actor: owner, id })).status, 'done')
  assert.ok((await botService.listGrants({ botId: 'ag_chgagent' })).some((grant) => grant.connectionId === done.connectionId))
  const states = await permissions.list({ botId: 'ag_chgagent', connectionId: done.connectionId ?? '', tools: DO_TOOLS })
  assert.deepEqual(states.map((each) => each.permission), ['allow', 'ask', 'ask'])
  assert.equal((await connectionAuthorizationService.get({ actor: owner, id: started.id })).status, 'done')
  mock.restoreAll()
})

test('connect takes a url, a name or a token only for kind mcp, and kind mcp needs its url', async () => {
  const wrong = await client.callTool({ name: 'connect', arguments: { description: 'Needed for the job', kind: 'linear', url: 'https://mcp.linear.app/mcp', origin: app } })
  assert.equal(wrong.isError, true)
  assert.match(textOf(wrong), /Only kind mcp takes a url/)
  const missing = await client.callTool({ name: 'connect', arguments: { description: 'Needed for the job', kind: 'mcp', name: 'Thing', origin: app } })
  assert.equal(missing.isError, true)
  assert.match(textOf(missing), /Send the MCP server's url/)
  assert.deepEqual((await client.listTools()).tools.map((tool) => tool.name).filter((name) => /connect|propose|request_connection/.test(name)), [])
  assert.equal(ownTools().get('connect')?.skill, 'openhut-connections')
})

test('asks list newest first, and ones made at the same moment keep one order', async () => {
  await db.updateTable('ask').set({ created_at: new Date('2026-11-26T10:00:00Z') }).where('agent_id', '=', 'ag_chgagent').execute()
  const ids = (await asks.list({ actor: owner, botId: 'ag_chgagent' })).map((each) => each.id)
  assert.ok(ids.length > 1)
  assert.deepEqual(ids, [...ids].sort().reverse())
})

test('an open ask stays in its chat however many were answered after it', async () => {
  const old = { agent_id: 'ag_chgagent', kind: 'move_routine', input: '{}', why: 'Runs at night.', origin: JSON.stringify(app), expires_at: new Date(Date.now() + 3600_000) }
  await db.insertInto('ask').values({ ...old, id: 'ask_waiting1', title: 'Move the nightly scan', status: 'open', created_at: new Date('2026-11-01T10:00:00Z') }).execute()
  await db.insertInto('ask').values(Array.from({ length: 50 }, (_, index) => ({ ...old, id: `ask_done${index}`, title: 'Done', status: 'done' as const, created_at: new Date('2026-12-01T10:00:00Z') }))).execute()
  assert.ok((await asks.list({ actor: owner, botId: 'ag_chgagent' })).some((each) => each.id === 'ask_waiting1'))
  await db.deleteFrom('ask').where('kind', '=', 'move_routine').execute()
})

test('an open ask shows a whole file, and once it is answered only the start of it is sent', async () => {
  const content = 'a'.repeat(300_000)
  const input = JSON.stringify({ name: 'push_files', arguments: { files: [{ path: 'logo.svg', content }] } })
  await db.insertInto('ask').values({ id: 'ask_bigfile', agent_id: 'ag_chgagent', kind: 'call_tool', input, title: 'Push files', why: 'Adds the logo.', origin: JSON.stringify(app) }).execute()
  const shown = async () => JSON.stringify((await asks.view({ actor: owner, id: 'ask_bigfile' })).input)
  assert.ok((await shown()).includes(content))
  await db.updateTable('ask').set({ status: 'done' }).where('id', '=', 'ask_bigfile').execute()
  assert.ok((await shown()).length < 25_000)
  assert.equal((await db.selectFrom('ask').select('input').where('id', '=', 'ask_bigfile').executeTakeFirstOrThrow()).input, input)
  await db.deleteFrom('ask').where('id', '=', 'ask_bigfile').execute()
})

test('a bot changes its own instructions at once, with no approval, no restart and no held wake; the owner can undo it and a member can\'t', async () => {
  const start = await db.selectFrom('agent').select(['name', 'instructions', 'soul', 'model', 'effort']).where('id', '=', 'ag_chgagent').executeTakeFirstOrThrow()
  activity.started('ag_chgagent')
  const applies = agentd.applies.length
  const before = told.length
  const said = textOf(await client.callTool({ name: 'self', arguments: { description: 'You asked for a quieter tone', instructions: '# Quiet\nNew.', origin: app } }))
  assert.match(said, /^Done: Changed its instructions\. It's in effect now; your owner can undo it in OpenHut\. Your new instructions are already in effect\./)
  assert.equal((await db.selectFrom('agent').select('instructions').where('id', '=', 'ag_chgagent').executeTakeFirstOrThrow()).instructions, '# Quiet\nNew.')
  assert.equal(botService.restartPending('ag_chgagent'), false)
  assert.ok(agentd.applies.slice(applies).every((each) => each.change === 'none'))
  activity.ended('ag_chgagent')
  const [change] = (await asks.list({ actor: owner, botId: 'ag_chgagent' })).filter((each) => each.kind === 'update_self')
  assert.deepEqual({ status: change.status, title: change.title, before: change.input.before }, { status: 'done', title: 'Changed its instructions', before: start })
  assert.ok((await asks.inChat({ botId: 'ag_chgagent', since: new Date(Date.now() - 60_000) })).includes(change.id), 'the chat shows the change as a card')
  await settled()
  assert.equal(told.length, before, 'nothing to tell the bot: it made the change')
  const logged = await db.selectFrom('tool_call').select(['tool', 'reason', 'approved_by']).where('agent_id', '=', 'ag_chgagent').where('tool', '=', 'update_self').orderBy('id', 'desc').executeTakeFirstOrThrow()
  assert.deepEqual(logged, { tool: 'update_self', reason: 'Changed its own settings', approved_by: null })

  await assert.rejects(asks.undo({ actor: { id: 'usr_chgmembr', email: 'member@example.com', role: 'member' }, id: change.id }), { status: 403 })
  const undone = await asks.undo({ actor: owner, id: change.id })
  assert.equal(undone.status, 'undone')
  assert.deepEqual(await db.selectFrom('agent').select(['name', 'instructions', 'soul', 'model', 'effort']).where('id', '=', 'ag_chgagent').executeTakeFirstOrThrow(), start)
  assert.equal((await asks.undo({ actor: owner, id: change.id })).status, 'undone', 'undoing twice is a no-op')
  await settled()
  assert.match(told.at(-1)?.text ?? '', /Your owner undid this: Changed its instructions\. It's back to how it was before\./)
  const undid = await db.selectFrom('tool_call').select(['reason', 'approved_by']).where('agent_id', '=', 'ag_chgagent').where('tool', '=', 'update_self').orderBy('id', 'desc').executeTakeFirstOrThrow()
  assert.deepEqual(undid, { reason: 'Undid its own change of settings', approved_by: 'usr_chgowner' })
  await assert.rejects(asks.undo({ actor: owner, id: idIn(await asks.create({ botId: 'ag_chgagent', kind: 'add_webhook', input: { name: 'No undo' }, description: 'Needed for the job', origin: app })) }), /can't be undone here/)
})

test('a bot changes its own soul at once, and the owner can undo it', async () => {
  const start = (await db.selectFrom('agent').select('soul').where('id', '=', 'ag_chgagent').executeTakeFirstOrThrow()).soul
  const said = textOf(await client.callTool({ name: 'self', arguments: { description: 'You asked me to sound less formal', soul: '## How you sound\nlowercase, plain.', origin: app } }))
  assert.match(said, /^Done: Changed its soul\..*Your new soul is already in effect\./)
  assert.equal((await db.selectFrom('agent').select('soul').where('id', '=', 'ag_chgagent').executeTakeFirstOrThrow()).soul, '## How you sound\nlowercase, plain.')
  const [change] = (await asks.list({ actor: owner, botId: 'ag_chgagent' })).filter((each) => each.kind === 'update_self' && each.title === 'Changed its soul')
  await asks.undo({ actor: owner, id: change.id })
  assert.equal((await db.selectFrom('agent').select('soul').where('id', '=', 'ag_chgagent').executeTakeFirstOrThrow()).soul, start)
})

test('a bot switches its own model by name, and the owner can undo it', async () => {
  const row = () => db.selectFrom('agent').select(['model', 'effort']).where('id', '=', 'ag_chgagent').executeTakeFirstOrThrow()
  const start = await row()
  const said = textOf(await client.callTool({ name: 'self', arguments: { description: 'You asked for Haiku', model: 'haiku 5.5', effort: 'high', origin: app } }))
  assert.match(said, /^Done: Switched to Haiku 5\.5 and set reasoning to High\./)
  assert.deepEqual(await row(), { model: 'claude:haiku', effort: 'high' })
  assert.match(textOf(await client.callTool({ name: 'self', arguments: { description: 'You asked for it', model: 'GPT Nine', origin: app } })), /No model called GPT Nine is on\. You can use: .*Haiku 5\.5/)
  const change = (await asks.list({ actor: owner, botId: 'ag_chgagent' })).find((each) => each.title.startsWith('Switched to'))!
  await asks.undo({ actor: owner, id: change.id })
  assert.deepEqual(await row(), start)
})

test('who can use a bot changes only once its owner approves, and names must be on the team', async () => {
  await addPeople({ id: 'usr_chgmayaa', email: 'maya@example.com', name: 'Maya Chen', role: 'member', removed_at: null })
  const share = (who: unknown) => asks.create({ botId: 'ag_chgagent', kind: 'share_bot', input: { who }, description: 'You asked me to', origin: app })
  const { name } = await db.selectFrom('agent').select('name').where('id', '=', 'ag_chgagent').executeTakeFirstOrThrow()
  await assert.rejects(share(['Zed']), /Nobody on the team is called Zed/)
  const people = await asks.get({ actor: owner, id: idIn(await share(['maya'])) })
  assert.equal(people.title, `Let only Maya Chen use ${name}`)
  assert.deepEqual((await botService.get({ actor: owner, id: 'ag_chgagent' })).people, [])
  assert.equal((await asks.approve({ actor: owner, id: people.id })).title, `Only Maya Chen can use ${name}`)
  assert.deepEqual((await botService.get({ actor: owner, id: 'ag_chgagent' })).people, ['maya@example.com'])
  await asks.approve({ actor: owner, id: idIn(await share('team')) })
  assert.equal((await botService.get({ actor: owner, id: 'ag_chgagent' })).shared, true)
  await asks.approve({ actor: owner, id: idIn(await share('private')) })
  const bot = await botService.get({ actor: owner, id: 'ag_chgagent' })
  assert.deepEqual([bot.shared, bot.people], [false, []])
})

test('a grant made in the app reaches the bot at once without a restart, even while it is busy', async () => {
  const connection = { id: 'cn_quietdb1' }
  await db.insertInto('connection').values({ id: connection.id, kind: 'postgres', name: 'Quiet DB', owner_id: 'usr_chgowner', config: seal('{}') }).execute()
  activity.started('ag_chgagent')
  const applies = agentd.applies.length
  await botService.createGrant({ actor: owner, agentId: 'ag_chgagent', connectionId: connection.id })
  activity.ended('ag_chgagent')
  assert.ok(agentd.applies.length > applies && agentd.applies.slice(applies).every((each) => each.change === 'none'))
  assert.equal(botService.restartPending('ag_chgagent'), false)
})

test('asking again for something still open shows the same card under the new reply', async () => {
  const ask = () => asks.create({ botId: 'ag_chgagent', kind: 'update_self', input: { name: 'Second try' }, description: 'Clearer name.', origin: app })
  const id = idIn(await ask())
  await new Promise((resolve) => setTimeout(resolve, 5))
  const since = new Date()
  assert.deepEqual(await asks.inChat({ botId: 'ag_chgagent', since }), [])
  assert.equal(idIn(await ask()), id)
  assert.deepEqual(await asks.inChat({ botId: 'ag_chgagent', since }), [id])
})

test('asking for the same thing twice while it is open gives back the first ask', async () => {
  await db.insertInto('channel').values({ id: 'ch_chgteleg', agent_id: 'ag_chgagent', kind: 'telegram', status: 'connected', account: '@chg_bot', owner_address: '15550002222', open: false, allowed: '', secrets: '' }).onConflict((oc) => oc.column('id').doNothing()).execute()
  const first = idIn(textOf(await client.callTool({ name: 'channel', arguments: { description: 'Same.', id: 'ch_chgteleg', allowed: ['15550004444'], origin: app } })))
  const again = idIn(textOf(await client.callTool({ name: 'channel', arguments: { description: 'Same again.', id: 'ch_chgteleg', allowed: ['15550004444'], origin: app } })))
  assert.equal(again, first)
  await asks.decline({ actor: owner, id: first })
})

test('an ask whose kind no plugin defines any more expires with a standard note', async () => {
  await db.insertInto('ask').values({ id: 'ask_gonekind', agent_id: 'ag_chgagent', kind: 'gone_kind', input: '{}', title: 'Do a gone thing', why: 'x', origin: JSON.stringify(app) }).execute()
  const gone = (await asks.list({ actor: owner, botId: 'ag_chgagent' })).find((each) => each.id === 'ask_gonekind')
  assert.equal(gone?.status, 'expired')
  const row = await db.selectFrom('ask').select('reply').where('id', '=', 'ask_gonekind').executeTakeFirstOrThrow()
  assert.match(row.reply ?? '', /Do a gone thing didn't happen: OpenHut can't do this kind of ask any more\./)
})

test('two plugins can\'t define one ask kind, and a kind with a tool becomes an MCP tool with a description', async () => {
  const kind = defineAsk({ input: z.object({ x: z.string() }), tool: 'Do x.', title: () => 'X', run: async () => undefined })
  assert.throws(() => asksPlugin([{ name: 'a', asks: { do_x: kind } }, { name: 'b', asks: { do_x: kind } }]), /Two plugins define the ask do_x/)
  const plugin = asksPlugin([{ name: 'a', asks: { do_x: kind } }])
  assert.deepEqual(Object.keys(plugin.tools ?? {}), ['do_x'])
  assert.deepEqual(Object.keys(plugin.tools?.do_x.input ?? {}), ['description', 'x'])
})

test('an ask posted in a channel is a card whose buttons answer it, and the answered card keeps only the link', async () => {
  const id = idIn(await asks.create({ botId: 'ag_chgagent', kind: 'update_self', input: { name: 'Pager' }, description: 'Clearer name.', origin: app }))
  const [{ card }] = await asks.cards([id])
  const ids = Object.values(card.elements).filter((each) => each.type === 'Button').map((each) => each.props.id)
  assert.deepEqual(ids, [`ask:${id}:approve`, `ask:${id}:decline`])
  await asks.keepPost({ id, post: { agentId: 'ag_chgagent', place: { platform: 'discord', chat_id: '1', chat_name: '' }, ref: 'm1' } })
  await asks.choose({ actor: owner, id, choice: 'approve' })
  const after = await asks.posts(id)
  assert.equal(after.posts[0].ref, 'm1')
  assert.deepEqual(Object.values(after.card?.elements ?? {}).filter((each) => each.type === 'Button'), [])
  assert.equal(after.card?.elements.card.props.status, 'done')
  await assert.rejects(asks.choose({ actor: owner, id, choice: 'pick9' }), /isn't on this ask/)
  await settled()
})

test('self renames the same bot on request and the owner can undo without changing its chats', async () => {
  const botId = 'ag_chgagent'
  const place = { platform: 'discord' as const, chat_id: '123', thread_id: '456', chat_name: 'updates' }
  const id = await threadService.placeThread({ botId, place })
  const read = async () => JSON.parse(textOf(await client.callTool({ name: 'self', arguments: {} })))
  const before = await read()
  const said = textOf(await client.callTool({ name: 'self', arguments: { name: '  Beacon  ', description: 'You asked me to rename myself Beacon.', origin: app } }))
  assert.match(said, /^Done: Renamed to Beacon\./)
  assert.deepEqual(await read(), { ...before, name: 'Beacon' })
  const change = (await asks.list({ actor: owner, botId })).find((row) => row.kind === 'update_self' && row.title === 'Renamed to Beacon')
  assert.ok(change)
  assert.equal(change.status, 'done')
  assert.equal(await threadService.placeThread({ botId, place }), id)
  await asks.undo({ actor: owner, id: change.id })
  assert.deepEqual(await read(), before)
  assert.equal(await threadService.placeThread({ botId, place }), id)
})
