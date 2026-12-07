import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { asks } from '../../../src/core/asks.ts'
import { agentService } from '../../../src/server/agents/agent-service.ts'
import { runSet } from '../../../src/server/agents/run-set.ts'
import { inbox } from '../../../src/server/inbox/inbox.ts'
import { config } from '../../../src/server/platform/config.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { threadService } from '../../../src/server/threads/thread-service.ts'
import { fakeAgentd, refresh, signIn } from '../../server/agents/signed-in.ts'
import { addPeople } from '../../server/people.ts'

fakeAgentd()
await migrate()
const person = (name: string, role: 'owner' | 'member') => ({ id: `usr_pf${name}`, email: `${name}@example.com`, role })
const admin = person('admin', 'owner')
const mo = person('mo', 'member')
const ana = person('ana', 'member')
const bob = person('bob', 'member')
await addPeople([admin, mo, ana, bob].map((each) => ({ ...each, name: each.email, removed_at: null })))
signIn()
runSet.watch()
await refresh()

let during: ((session: string) => Promise<void>) | undefined
const hermes = createServer((req, res) => {
  req.resume().on('end', async () => {
    const session = String(req.headers['x-hermes-session-id'])
    if (!req.url?.includes('/chat/completions') || session.endsWith('.title')) return res.writeHead(404).end()
    const work = during
    during = undefined
    await work?.(session)
    res.writeHead(200, { 'content-type': 'text/event-stream' }).end(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: 'Asked.' } }] })}\n\ndata: [DONE]\n\n`)
  })
})
await new Promise<void>((resolve) => hermes.listen(0, '127.0.0.1', resolve))
config.agentApi = `http://127.0.0.1:${(hermes.address() as AddressInfo).port}`
test.after(() => hermes.close())

const ops = await agentService.create({ actor: mo, name: 'Ops', shared: true })
const diary = await agentService.create({ actor: mo, name: 'Diary' })
await refresh()
const CARD = { title: 'Accept the offer?', text: 'It pays 100.', actions: [{ label: 'Yes', reply: 'Accept it.' }] }
const send = async ({ agentId, origin }: { agentId: string; origin: object }) => /ask_[a-z0-9]+/.exec(await asks.create({ agentId, kind: 'send_card', input: CARD, description: 'Needed for the job', origin }))?.[0] ?? ''

async function told({ by, agentId = ops.id, origin = (session) => ({ platform: 'api_server', chat_id: session }) }: { by: (typeof mo)[]; agentId?: string; origin?: (session: string) => object }): Promise<{ id: string; threadId: string }> {
  const threadId = await threadService.open({ agentId, title: 'Talk', origin: { platform: 'app', label: 'OpenHut' } })
  let id = ''
  during = async (session) => { id = await send({ agentId, origin: origin(session) }) }
  const answer = threadService.answer
  threadService.answer = async () => ({ text: '', saved: false })
  for (const actor of by) {
    const { said } = await threadService.chat({ actor, id: threadId, body: { trigger: 'submit-message', message: { id: `m${actor.id}`, role: 'user', parts: [{ type: 'text', text: 'Any offers?' }] } } })
    await inbox.receive({ agentId, where: threadId, said: [said!] })
  }
  threadService.answer = answer
  await threadService.answer({ threadId })
  assert.ok(id)
  return { id, threadId }
}

async function readers(id: string, agentId = ops.id): Promise<string[]> {
  const found: string[] = []
  for (const actor of [admin, mo, ana, bob]) {
    const waiting = (await asks.waiting({ actor })).some((each) => each.id === id)
    const listed = (await asks.list({ actor, agentId })).some((each) => each.id === id)
    const read = await asks.get({ actor, id }).then(() => true, () => false)
    assert.deepEqual([listed, read], [waiting, waiting], actor.email)
    if (waiting) found.push(actor.email)
  }
  return found
}

test.afterEach(async () => { await db.deleteFrom('ask').execute() })

test('on a shared agent, a card is only for the person whose message it was answering', async () => {
  const { id, threadId } = await told({ by: [ana] })
  assert.deepEqual(await readers(id), [ana.email])
  for (const actor of [admin, mo, bob]) {
    await assert.rejects(asks.approve({ actor, id, answer: { reply: 'No.' } }), { status: 404 })
    await assert.rejects(asks.decline({ actor, id }), { status: 404 })
    await assert.rejects(asks.remind({ actor, id, at: null }), { status: 404 })
    assert.notEqual((await threadService.view({ actor, id: threadId })).status, 'needs')
  }
  assert.equal((await threadService.view({ actor: ana, id: threadId })).status, 'needs')
  const other = await told({ by: [bob] })
  assert.notEqual(other.id, id, 'the same question to Bob is his own card')
  assert.deepEqual(await readers(other.id), [bob.email])

  during = async (session) => { other.id = await send({ agentId: ops.id, origin: { platform: 'api_server', chat_id: session } }) }
  await asks.approve({ actor: ana, id, answer: { reply: 'A secret number: 4417.' } })
  await threadService.answer({ threadId })
  assert.deepEqual(await readers(other.id), [ana.email], 'the next card after her answer is hers too')
  for (const actor of [admin, mo, bob]) {
    assert.doesNotMatch(JSON.stringify(await asks.list({ actor, agentId: ops.id })), /4417/)
    assert.doesNotMatch(JSON.stringify(await threadService.get({ actor, id: threadId })), /4417|Accept the offer/)
  }
})

test('without one person the server saw, the card is for the agent\'s owner', async () => {
  assert.deepEqual(await readers((await told({ by: [ana, bob] })).id), [mo.email], 'two people in one go')
  await db.deleteFrom('ask').execute()
  assert.deepEqual(await readers(await send({ agentId: ops.id, origin: { platform: 'api_server', chat_id: ops.id } })), [mo.email], 'no turn running')
  await db.deleteFrom('ask').execute()
  assert.deepEqual(await readers(await send({ agentId: ops.id, origin: { platform: 'slack', chat_id: 'C1', user_id: 'U1' } })), [mo.email], 'Slack')
})

test('an agent can\'t pick the person: neither an id nor another thread counts', async () => {
  const named = await told({ by: [ana], origin: (session) => ({ platform: 'api_server', chat_id: session, user_id: bob.id, personId: bob.id }) })
  assert.deepEqual(await readers(named.id), [ana.email])
  const elsewhere = await told({ by: [ana], origin: () => ({ platform: 'api_server', chat_id: named.threadId, user_id: bob.id }) })
  assert.deepEqual(await readers(elsewhere.id), [mo.email])
})

test('a private agent\'s asks are only in its owner\'s Inbox, though an admin may still answer an approval', async () => {
  const id = await send({ agentId: diary.id, origin: { platform: 'api_server', chat_id: diary.id } })
  assert.deepEqual(await readers(id, diary.id), [mo.email])
  await asks.create({ agentId: diary.id, kind: 'add_webhook', input: { name: 'Alerts' }, description: 'Needed for the job', origin: { platform: 'api_server', chat_id: diary.id } })
  assert.deepEqual(await asks.waiting({ actor: admin }), [])
  const [webhook] = (await asks.waiting({ actor: mo })).filter((each) => each.kind === 'add_webhook')
  await assert.rejects(asks.remind({ actor: admin, id: webhook!.id, at: null }), { status: 403 })
  assert.equal((await asks.decline({ actor: admin, id: webhook!.id })).status, 'declined')
})
