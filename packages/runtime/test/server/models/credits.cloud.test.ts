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
const { credits } = await import('../../../src/server/models/credits.cloud.ts')
const { providerService } = await import('../../../src/server/models/provider-service.ts')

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
