import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { asks } from '../../../src/core/asks.ts'
import { adapters } from '../../../src/plugins/coders/adapters.ts'
import { runOf, runs } from '../../../src/plugins/coders/run.ts'
import { delegations } from '../../../src/plugins/delegations/service.ts'
import { chatIn, fakeLoop } from '../../helpers/fake-loop.ts'
import { sleep } from '../../../src/server/bots/sleep.ts'
import { gatewayServer } from '../../../src/server/gateway/gateway-server.ts'
import { agentd } from '../../../src/computers/runtime.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { gatewayToken, seal } from '../../../src/server/platform/secrets.ts'
import { threadService } from '../../../src/server/threads/thread-service.ts'
import { fakeDigitalOcean } from '../../server/gateway/fixtures/fake-digitalocean.ts'
import { addPeople } from '../../server/people.ts'

const BOT = 'ag_codermcp'
const OTHER = 'ag_codermcpb'
const owner = { id: 'usr_codermcp', email: 'codermcp@example.com', role: 'owner' as const }
const digitalocean = await fakeDigitalOcean()
const skip = digitalocean ? false : 'no non-loopback address to serve the fake MCP server on'
await migrate()
await addPeople({ id: owner.id, email: owner.email, role: 'owner', removed_at: null })
for (const [id, net] of [[BOT, 101], [OTHER, 102]] as const) await db.insertInto('agent').values({ id, name: id, owner_id: owner.id, instructions: '#', model: 'sonnet', net, channel_key: seal('k'.repeat(48)), coders: ['claude'] }).execute()
await db.insertInto('connection').values({ id: 'cn_codermcp1', kind: 'mcp', name: 'DigitalOcean', owner_id: owner.id, config: seal(JSON.stringify({ url: digitalocean?.url ?? 'http://192.0.2.1/mcp' })) }).execute()
await db.insertInto('connection_access').values({ id: 'gr_codermcp1', connection_id: 'cn_codermcp1', agent_id: BOT, created_at: new Date() }).execute()

const gateway = gatewayServer.create().listen(0, '127.0.0.1')
await once(gateway, 'listening')
const gw = `http://127.0.0.1:${(gateway.address() as AddressInfo).port}`
const tokenOf = (id: string) => gatewayToken({ id, epoch: 0 })

const home = mkdtempSync(join(tmpdir(), 'coder-mcp-'))
const fake = join(home, 'fake-claude.mjs')
writeFileSync(fake, `
const [threadId, resumed] = process.argv.slice(2)
const say = (event) => console.log(JSON.stringify(event))
say({ type: 'system', subtype: 'init', session_id: 'ses_1' })
let text = 'Deleted it.'
if (!resumed) {
  const params = { name: 'call_tool', arguments: { description: 'Delete the old cluster', name: 'mcp_mcp_invoke_tool', arguments: { name: 'databases/db-cluster-delete', arguments: {} } } }
  const res = await fetch(process.env.OPENHUT_GATEWAY + '/mcp/' + threadId, { method: 'POST', headers: { authorization: 'Agent ' + process.env.OPENHUT_AGENT_TOKEN, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params }) })
  text = (await res.json()).result.content[0].text
}
say({ type: 'assistant', message: { content: [{ type: 'text', text }] } })
say({ type: 'result', subtype: 'success', is_error: false, result: text })
`)
const sh = promisify(execFile)
agentd.exec = async ({ command }) => sh('sh', ['-c', command], { env: { ...process.env, HOME: home, OPENHUT_GATEWAY: gw, OPENHUT_AGENT_TOKEN: tokenOf(BOT) } }).then(({ stdout }) => ({ output: stdout, code: 0, timedOut: false }), () => ({ output: '', code: 1, timedOut: false }))
sleep.awake = async () => {}
adapters.claude.line = ({ threadId, resume }) => `node ${fake} ${threadId} ${resume ? 'resumed' : ''}`
const woken: string[] = []
fakeLoop(({ session, text }) => {
  if (chatIn(session) === BOT) woken.push(text)
  return 'Reviewed the worker report.'
})
test.after(() => { gateway.close(); digitalocean?.close() })

const start = async () => (await delegations.run({ botId: BOT, parentId: BOT, coder: 'claude', brief: 'Clean up', title: 'Clean up', cwd: home, flags: [] })).match(/(th_\w+)/)![1]!
const statusOf = async (id: string) => (await runOf({ threadId: id }))!.status
async function settle(id: string): Promise<void> {
  for (let i = 0; i < 400 && await statusOf(id) === 'working'; i++) {
    await runs.round()
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  assert.notEqual(await statusOf(id), 'working')
}
const raw = ({ id, token, method = 'POST' }: { id: string; token: string; method?: string }) => fetch(`${gw}/mcp/${id}`, { method, headers: { authorization: `Agent ${token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, ...method === 'POST' && { body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) } }).then((res) => res.status)

test('a run gets its bot\'s apps over MCP, and none of OpenHut\'s own tools', { skip }, async () => {
  const id = await start()
  await settle(id)
  const client = new Client({ name: 'run', version: '1' })
  await client.connect(new StreamableHTTPClientTransport(new URL(`${gw}/mcp/${id}`), { requestInit: { headers: { Authorization: `Bearer ${tokenOf(BOT)}` } } }))
  const call = async (name: string, args: Record<string, unknown>) => {
    const { content, isError } = await client.callTool({ name, arguments: args }) as { content: { text: string }[]; isError?: boolean }
    return { text: content[0]!.text, isError: isError === true }
  }
  assert.deepEqual((await client.listTools()).tools.map((tool) => tool.name), ['list_tools', 'describe_tool', 'call_tool'])
  assert.match((await call('list_tools', {})).text, /mcp_mcp_invoke_tool \[DigitalOcean/)
  assert.deepEqual(await call('call_tool', { description: 'Check the clusters', name: 'mcp_mcp_invoke_tool', arguments: { name: 'databases/db-cluster-list', arguments: {} } }), { text: '{"ran":"databases/db-cluster-list"}', isError: false })
  for (const name of ['delegate', 'post_message', 'channel']) {
    const refused = await call('call_tool', { description: 'Do it for the test', name, arguments: {} })
    assert.equal(refused.isError, true)
    assert.match(refused.text, /belongs to the bot that started you/)
  }
  await client.close()
})

test('only the run\'s own bot reaches it, with POST', { skip }, async () => {
  const id = await start()
  await settle(id)
  assert.equal(await raw({ id, token: tokenOf(BOT) }), 200)
  assert.equal(await raw({ id, token: tokenOf(OTHER) }), 404)
  assert.equal(await raw({ id: 'th_nosuchrun', token: tokenOf(BOT) }), 404)
  assert.equal(await raw({ id, token: 'ag_codermcp.forged' }), 401)
  assert.equal(await raw({ id, token: tokenOf(BOT), method: 'GET' }), 405, 'an open stream would hold one of the bot\'s request slots')
})

test('a call that asks first holds the run, and the answer carries it on in its own thread', { skip }, async () => {
  await db.deleteFrom('ask').where('agent_id', '=', BOT).execute()
  digitalocean!.invoked.length = 0
  woken.length = 0
  const id = await start()
  await settle(id)
  const ask = await db.selectFrom('ask').select(['id', 'title']).where('agent_id', '=', BOT).where('status', '=', 'open').executeTakeFirstOrThrow()
  const held = await threadService.get({ id })
  assert.equal(held.progress?.state, 'needs_you')
  assert.equal(held.progress?.waitingOn, `an approval: ${ask.title}`)
  assert.ok(!held.messages.some(message => message.parts.some(part => part.type === 'data-asks')))
  const approvals = async () => (await threadService.get({ id: BOT })).messages.flatMap(message => message.parts.flatMap(part => part.type === 'data-asks' && Array.isArray(part.data) ? part.data : []))
  assert.deepEqual((await approvals()).filter(id => id === ask.id), [ask.id], 'the approval appears once in the parent chat')
  assert.match(woken.at(-1)!, /: waiting\..*It isn't finished: it waits for an approval/s)
  assert.deepEqual(digitalocean!.invoked, [])

  await asks.approve({ actor: owner, id: ask.id, answer: { always: false } })
  for (let i = 0; i < 200 && woken.length < 2; i++) {
    await runs.round()
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  assert.deepEqual(digitalocean!.invoked, ['databases/db-cluster-delete'])
  assert.equal((await threadService.get({ id })).progress?.state, 'done')
  assert.deepEqual((await approvals()).filter(id => id === ask.id), [ask.id], 'the answer stays in the parent history')
  assert.match(woken[1]!, /: done\..*It said: Deleted it\./s)
})
