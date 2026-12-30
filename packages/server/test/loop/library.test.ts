import { test } from 'node:test'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import assert from 'node:assert/strict'
import { BACKGROUND_CONTEXT as ctx } from '@earendil-works/chord/context'
import { DatabaseSync } from 'node:sqlite'
import { loop } from '../../src/loop/index.ts'
import { codemode as described, library, longestSleep } from '../../src/loop/library.ts'
import { createCodemodeExtension } from '@earendil-works/pi-durable/codemode'
import { agentd } from '../../src/computers/runtime.ts'
import { sleep } from '../../src/server/bots/sleep.ts'
import { gatewayServer } from '../../src/server/gateway/gateway-server.ts'
import { seal } from '../../src/server/platform/secrets.ts'
import { gate } from '../helpers/fake-loop.ts'
import { fakeDigitalOcean } from '../server/gateway/fixtures/fake-digitalocean.ts'
import { botService } from '../../src/server/bots/bot-service.ts'
import { config } from '../../src/server/platform/config.ts'
import { db, migrate } from '../../src/server/platform/db.ts'
import { connectionService } from '../../src/plugins/connections/connection-service.ts'
import { removal } from '../../src/server/bots/removal.ts'

test('the terminal finds the longest sleep anywhere in a command', () => {
  assert.equal(longestSleep('sleep 170'), 170)
  assert.equal(longestSleep('curl -fs x; sleep 60 && curl -fs x'), 60)
  assert.equal(longestSleep('until curl -fs x; do sleep 15; done'), 15)
  assert.equal(longestSleep('npm test --sleep 90'), 0)
  assert.equal(longestSleep('echo asleep 99'), 0)
})

test('the code mode tool asks for a description for the owner', () => {
  const tool = described(createCodemodeExtension({ sandbox: {} as never, models: false })).tools!.find((each) => each.name === 'codemode')!
  assert.deepEqual(Object.keys((tool.parameters as { properties: object }).properties), ['code', 'description'])
  assert.match(tool.description, /one short sentence for your owner/)
})

test('wiping an org removes each bot\'s conversations and runs the other cleanups', async () => {
  await migrate()
  await db.insertInto('account').values({ id: 'acc_loop1', email: 'loop@acme.dev' }).execute()
  await db.insertInto('member').values({ id: 'usr_loop1', account_id: 'acc_loop1', role: 'admin' }).execute()
  await db.insertInto('agent').values({ id: 'ag_loop1', name: 'Loop', owner_id: 'usr_loop1', instructions: 'x', model: 'claude:sonnet', net: 249, channel_key: 'x' }).execute()
  const harness = await library.harness()
  const [gone, kept] = [await harness.createConversation({ ownership: { kind: 'ownerless' } }, ctx), await harness.createConversation({ ownership: { kind: 'ownerless' } }, ctx)]
  await db.insertInto('loop_session').values({ agent_id: 'ag_loop1', key: 'ag_loop1', session: String(gone.id) }).execute()
  const file = new DatabaseSync(`${config.dataDir}/loop.sqlite`)
  for (const [at, id] of [gone.id, kept.id].entries()) file.prepare('insert into entries (id, conversation_id, commit_seq, record) values (?, ?, 1, ?)').run(900_000 + at, Number(id), '{}')
  const left: string[] = []
  removal.on(async (id) => { left.push(id) })

  await botService.wipe()

  const count = (table: string, id: number) => file.prepare(`select count(*) as n from ${table} where ${table === 'conversations' ? 'id' : 'conversation_id'} = ?`).get(id)!.n
  assert.deepEqual([count('entries', Number(gone.id)), count('conversations', Number(gone.id))], [0, 0])
  assert.deepEqual([count('entries', Number(kept.id)), count('conversations', Number(kept.id))], [1, 1])
  assert.deepEqual(left, ['ag_loop1'])
  file.close()
})

const CODER = 'ag_loopcode'
const digitalocean = await fakeDigitalOcean()
const skip = digitalocean ? false : 'no non-loopback address to serve the fake MCP server on'

async function codemode(code: string): Promise<string> {
  const text = `call: ${JSON.stringify({ tool: 'codemode', args: { code } })}`
  let said = ''
  for await (const event of loop.chat({ agent: { id: CODER, name: CODER, net: 248, channel_key: 'x' }, session: CODER, message: { role: 'user', content: text }, system: '', signal: new AbortController().signal, id: `r${Date.now()}` })) {
    if (event.type === 'text') said += event.delta
    if (event.type === 'error') throw new Error(event.message)
  }
  return said
}

test('code mode', { skip }, async (t) => {
  await migrate()
  await db.insertInto('account').values({ id: 'acc_loopcode', email: 'loopcode@acme.dev' }).onConflict((c) => c.doNothing()).execute()
  await db.insertInto('member').values({ id: 'usr_loopcode', account_id: 'acc_loopcode', role: 'owner' }).onConflict((c) => c.doNothing()).execute()
  await db.insertInto('agent').values({ id: CODER, name: CODER, owner_id: 'usr_loopcode', instructions: '#', model: 'claude:sonnet', net: 248, channel_key: seal('k'.repeat(48)) }).execute()
  await db.insertInto('connection').values({ id: 'cn_loopcode', kind: 'mcp', name: 'DigitalOcean', owner_id: 'usr_loopcode', config: seal(JSON.stringify({ url: digitalocean!.url })) }).execute()
  await db.insertInto('connection_access').values({ id: 'gr_loopcode', connection_id: 'cn_loopcode', agent_id: CODER, created_at: new Date() }).execute()
  const gateway = gatewayServer.create().listen(0, '127.0.0.1')
  await once(gateway, 'listening')
  const port = config.gatewayPort
  config.gatewayPort = (gateway.address() as AddressInfo).port
  const awake = sleep.awake
  sleep.awake = async () => {}
  t.after(() => {
    gateway.close()
    digitalocean?.close()
    config.gatewayPort = port
    sleep.awake = awake
  })
  await t.test('each reply reports only the tokens used during that turn', async () => {
    const totals: number[] = []
    for (const content of ['Hello', 'Hello again']) {
      const events = loop.chat({ agent: { id: CODER, name: CODER, net: 248, channel_key: 'x' }, session: 'usage', message: { role: 'user', content }, system: '', signal: new AbortController().signal, onTokens: (tokens) => totals.push(tokens) })
      for await (const event of events) if (event.type === 'error') throw new Error(event.message)
    }
    assert.deepEqual(totals, [20, 20])
  })

  await t.test('a message sent while a command runs reaches the model right after it, in the same run, and the command is never cut', async (t) => {
    const release = gate()
    const running = gate()
    let commands = 0
    t.mock.method(agentd, 'exec', async () => {
      commands++
      running.open()
      await release.opened
      return { output: 'all green', code: 0, timedOut: false }
    })
    const agent = { id: CODER, name: CODER, net: 248, channel_key: 'x' }
    const heard: string[] = []
    const chat = (async () => {
      for await (const event of loop.chat({ agent, session: 'steered', id: 'first', message: { role: 'user', content: `call: ${JSON.stringify({ tool: 'terminal', args: { command: 'npm test', description: 'Run the tests' } })}` }, system: '', signal: new AbortController().signal })) {
        if (event.type === 'taken') heard.push(`taken ${event.id}`)
        if (event.type === 'text') heard.push(event.delta)
        if (event.type === 'done') heard.push(event.finish ?? '')
      }
    })()
    await running.opened
    const steer = (id: string) => loop.steer({ agent, session: 'steered', id, message: { role: 'user', content: `Then ${id}` } })
    assert.deepEqual([steer('merge'), steer('tag')], [true, true])
    await new Promise((resolve) => setTimeout(resolve, 100))
    assert.deepEqual(heard, [], 'nothing changes until the command is done')
    release.open()
    await chat
    assert.equal(commands, 1, 'it ran once, to its end')
    assert.deepEqual(heard, ['taken merge', 'taken tag', 'ECHO: Then tag', 'end_turn'])
    assert.equal(steer('late'), false, 'a run that ended takes nothing')
  })

  await t.test('a reply cut off at its length limit carries on, its half-written tool call never runs, and it gives up in the end', async (t) => {
    const exec = t.mock.method(agentd, 'exec', async () => ({ output: '', code: 0, timedOut: false }))
    const ask = async (content: string) => {
      const heard: string[] = []
      for await (const event of loop.chat({ agent: { id: CODER, name: CODER, net: 248, channel_key: 'x' }, session: 'cut', message: { role: 'user', content }, system: '', signal: new AbortController().signal })) {
        if (event.type === 'text') heard.push(event.delta)
        if (event.type === 'tool' || event.type === 'error' || event.type === 'done') heard.push(event.type)
      }
      return heard
    }
    const [said, ...rest] = await ask(`get cut off, call: ${JSON.stringify({ tool: 'terminal', args: { command: 'ls' } })}`)
    assert.match(said!, /^ECHO: .*without repeating anything/)
    assert.deepEqual(rest, ['done'])
    assert.equal(exec.mock.callCount(), 0)
    const again = await ask('always cut off')
    assert.deepEqual([again.length, again.at(-1)], [5, 'done'], 'the reply and three more tries')
  })

  const invoke = (name: string) => `tools.call_tool({ description: 'Work on the clusters', name: 'mcp_mcp_invoke_tool', arguments: { name: 'databases/${name}', arguments: {} } })`

  await t.test('a script calls the bot\'s apps and only what it prints reaches the model', async () => {
    const said = await codemode(`const listed = JSON.parse(await ${invoke('db-cluster-list')}); text('ran ' + listed.ran)`)
    assert.match(said, /ran databases\/db-cluster-list/)
    assert.deepEqual(digitalocean!.invoked, ['databases/db-cluster-list'])
  })

  await t.test('a script that reaches an approval makes one card and runs nothing after it', async () => {
    const said = await codemode(`for (const n of [1, 2, 3]) { try { await ${invoke('db-cluster-delete')} } catch (e) { text(n + ': ' + e.message.split('\\n')[0].slice(0, 40)) } }`)
    assert.match(said, /1: Asked for approval/)
    assert.match(said, /2: Not run: an earlier call in this script/)
    assert.match(said, /3: Not run: an earlier call in this script/)
    const open = await db.selectFrom('ask').select('id').where('agent_id', '=', CODER).where('status', '=', 'open').execute()
    assert.equal(open.length, 1)
    assert.deepEqual(digitalocean!.invoked, ['databases/db-cluster-list'])
  })

  await t.test('Stop takes back a call that waits its turn', async (t) => {
    const stop = new AbortController()
    const signals: (AbortSignal | undefined)[] = []
    t.mock.method(connectionService, 'call', ({ signal }: { signal?: AbortSignal }) => {
      signals.push(signal)
      stop.abort()
      return new Promise((_, reject) => signal!.addEventListener('abort', () => reject(signal!.reason), { once: true }))
    })
    const text = `call: ${JSON.stringify({ tool: 'codemode', args: { code: `await ${invoke('db-cluster-list')}` } })}`
    for await (const event of loop.chat({ agent: { id: CODER, name: CODER, net: 248, channel_key: 'x' }, session: 'stopped', message: { role: 'user', content: text }, system: '', signal: stop.signal })) if (event.type === 'error') throw new Error(event.message)
    assert.deepEqual(signals.map((signal) => signal?.aborted), [true])
  })

  await t.test('a script returning part of a screenshot gets a readable tool result instead of sending the broken image', async () => {
    const said = await codemode("text('before'); image('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB'); text('after')")
    assert.match(said, /before.*incomplete image.*after/is)
  })

  await t.test('a spinning script stops at its deadline and gives its slot back', async () => {
    for (let i = 0; i <= config.maxTurns; i++) assert.match(await codemode('// @options: {"timeout_ms": 200}\nwhile (true) {}'), /timed out/i)
  })
})
