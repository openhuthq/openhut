import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'

const key = { limit: 0, usage: 1.25 }
const fake = createServer(async (req, res) => {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk as Buffer)
  const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) as { limit?: number } : {}
  const reply = (status: number, json: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(json))
  if (req.url === '/api/v1/key') return reply(200, { data: {} })
  if (req.url === '/api/v1/models') return reply(200, { data: [{ id: 'deepseek/deepseek-v4.1-flash', name: 'Flash' }] })
  if (req.headers.authorization !== 'Bearer prov-key') return reply(401, {})
  if (req.method === 'POST' && req.url === '/api/v1/keys') { key.limit = body.limit ?? 0; return reply(200, { key: 'sk-or-org-1234567', data: { hash: 'h1' } }) }
  if (req.method === 'GET' && req.url === '/api/v1/keys/h1') return reply(200, { data: key })
  if (req.method === 'PATCH' && req.url === '/api/v1/keys/h1') { key.limit = body.limit ?? key.limit; return reply(200, { data: key }) }
  reply(404, {})
})
fake.listen(0, '127.0.0.1')
await once(fake, 'listening')
const { config } = await import('../../../src/server/platform/config.ts')
Object.assign(config, { openrouterApi: `http://127.0.0.1:${(fake.address() as AddressInfo).port}/api`, openrouterProvisioningKey: 'prov-key' })
after(() => fake.close())

const { migrate } = await import('../../../src/server/platform/db.ts')
const { credits } = await import('../../../src/plugins/models/credits.cloud.ts')
const { providerService } = await import('../../../src/plugins/models/provider-service.ts')

test('an org opens with the welcome grant on its own key, and a grant raises it', async () => {
  await migrate()
  await credits.open({ slug: 'acme' })
  assert.equal(providerService.credits('credits'), true)
  assert.deepEqual(await credits.balance(), { object: 'balance', granted: 5, used: 1.25, left: 3.75 })
  await credits.open({ slug: 'acme' })
  assert.equal(key.limit, 5)
  await credits.grant({ usd: 10 })
  assert.equal((await credits.balance()).left, 13.75)
})

test('box time comes out of the same credits, once per dollar, and an org at zero puts its awake agents to sleep', async () => {
  const { mock } = await import('node:test')
  const { db } = await import('../../../src/server/platform/db.ts')
  const { agentd } = await import('../../../src/server/platform/agentd.ts')
  const { sleep } = await import('../../../src/server/agents/sleep.ts')
  const { compute } = await import('../../../src/plugins/models/compute.cloud.ts')
  const { addPeople } = await import('../../server/people.ts')
  await addPeople({ id: 'usr_compute', email: 'compute@example.com', role: 'owner' })
  await db.insertInto('agent').values({ id: 'ag_compute', name: 'Box', owner_id: 'usr_compute', instructions: '#', model: 'claude:sonnet', net: 77, channel_key: 'k', awake: true }).execute()
  const rested: string[] = []
  mock.method(sleep, 'rest', async (id: string) => { rested.push(id) })
  const costs = mock.method(agentd, 'costs', async () => ({ costs: { ag_compute: 0.5 } }))
  const before = key.limit
  await compute.charge()
  await compute.charge()
  assert.equal(key.limit, before - 0.5)
  assert.deepEqual(rested, [])
  costs.mock.mockImplementation(async () => ({ costs: { ag_compute: 50 } }))
  await compute.charge()
  assert.equal((await credits.balance()).left, 0)
  assert.deepEqual(rested, ['ag_compute'])
  mock.restoreAll()
})
