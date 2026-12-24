import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import { fakeLoop } from '../../helpers/fake-loop.ts'
import { botTools } from '../../helpers/bot-tools.ts'
import { botService } from '../../../src/server/bots/bot-service.ts'
import { threadService } from '../../../src/server/threads/thread-service.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { memory, settingsMemory } from '../../../src/server/memory/index.ts'
import { remoteTools } from '../../../src/server/remote/tools.ts'
import { fakeAgentd, signIn, refresh } from '../../server/bots/signed-in.ts'
import { addPeople } from '../../server/people.ts'

test('one correction reaches six bots and scoped MCP through their real tool adapters', async () => {
  fakeAgentd()
  await migrate()
  const actor = { id: 'usr_market01', email: 'owner@example.com', role: 'owner' as const }
  await addPeople([{ ...actor, removed_at: null }])
  signIn()
  await refresh()
  const bots: { id: string }[] = []
  for (const name of ['Lead','Analyst','Copywriter','SEO','Ads','Social']) bots.push(await botService.create({ actor, name }))
  await refresh()
  const original = await memory({ id: bots[0]!.id, author: 'Lead', source: 'Chat' }, async () => ({
    kind: 'edit', summary: 'Launch date', pages: [{ id: 'new1', topic: 'Marketing', title: 'Launch', body: 'Public launch January 15', links: [] }],
  })).remember('Public launch January 15')

  // Stub only inference. Exercise the model adapter, gateway request, tool dispatch and persisted revisions.
  const fetch = globalThis.fetch
  mock.method(globalThis, 'fetch', async (input: string | Request | URL, init?: RequestInit) => {
    if (!String(input).includes('/test-llm/')) return fetch(input,init)
    const request = JSON.parse(String(init?.body))
    assert.ok(!request.tools?.length)
    const page = { id: original.page, title: 'Launch', topic: 'Marketing', body: 'Public launch January 22', links: [] }
    const content = JSON.stringify({ kind: 'edit', summary: 'Launch moved to January 22', pages: [page] })
    const event = { id: 'completion', object: 'chat.completion.chunk', created: 1, model: 'test', choices: [{ index: 0, delta: { role: 'assistant', content }, finish_reason: 'stop' }] }
    return new Response('data: '+ JSON.stringify(event) +'\n\ndata: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } })
  })
  const answers = new Map<string,string>()
  fakeLoop(async ({ agentId, session }) => {
    if (session.includes('.')) return 'Done'
    const args = agentId === bots[1]!.id ? { name: 'remember', arguments: { change: 'Public launch moved to January 22' } } : { name: 'recall', arguments: { question: 'public launch' } }
    const result = await (await botTools(agentId)).callTool({ name: args.name, arguments: { ...args.arguments, origin: { platform: 'api_server', chat_id: session } } })
    const text = result.content[0]!.text
    answers.set(agentId,text)
    return text
  })
  for (const index of [1,0,2,3,4,5]) {
    const botId = bots[index]!.id
    const threadId = await threadService.begin({ actor, botId, text: index === 1 ? 'Change the public launch to January 22' : 'When is launch?' })
    await threadService.answer({ threadId })
    assert.match(answers.get(botId) ?? '', /January 22/)
  }
  const denied = await threadService.begin({ actor, botId: bots[0]!.id, text: 'When is launch?', client: 'revoked-client' })
  await threadService.answer({ threadId: denied })
  assert.match(answers.get(bots[0]!.id) ?? '', /required Memory permission/)
  assert.equal((await settingsMemory.history()).length,2)
  const tools = remoteTools({ access: { caller: actor, scopes: new Set(['read','memory_read']) }, api: async () => { throw new Error('Unexpected bot lookup') } })
  assert.equal(tools.remember,undefined)
  assert.match(String(await tools.recall!.run({ question: 'public launch' } as never)), /January 22/)
  await db.deleteFrom('agent').where('id','=',bots[1]!.id).execute()
  assert.equal((await settingsMemory.list())[0]!.body,'Public launch January 22')
})
