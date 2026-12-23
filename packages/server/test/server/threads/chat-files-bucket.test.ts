import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { sql } from 'kysely'

const bucket = new Map<string, Buffer>()
const server = createServer((req, res) => {
  const chunks: Buffer[] = []
  req.on('data', (chunk: Buffer) => chunks.push(chunk))
  req.on('end', () => {
    const key = decodeURIComponent(req.url ?? '')
    if (req.method === 'PUT') bucket.set(key, Buffer.concat(chunks))
    if (req.method === 'DELETE') bucket.delete(key)
    const body = req.method === 'GET' ? bucket.get(key) : undefined
    res.statusCode = req.method === 'GET' && !body ? 404 : 200
    res.end(body)
  })
})
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
process.env.OPENHUT_FILES_S3 = `http://key:secret@127.0.0.1:${(server.address() as AddressInfo).port}/files`

const { db, migrate } = await import('../../../src/server/platform/db.ts')
const { chatFiles } = await import('../../../src/server/threads/chat-files.ts')
const { seal } = await import('../../../src/server/platform/secrets.ts')
const { addPeople } = await import('../people.ts')

test('turning on a bucket moves files kept in the database to it', async () => {
  await migrate()
  await addPeople({ id: 'usr_bucketow', email: 'bucket@example.com', name: 'Bo', role: 'owner', removed_at: null })
  await db.insertInto('agent').values({ id: 'ag_bucketag', name: 'Bucket', owner_id: 'usr_bucketow', instructions: '# Bucket', model: 'sonnet', net: 44, channel_key: seal('k'.repeat(48)) }).execute()
  await sql`create table file_blob (key text primary key, body bytea not null)`.execute(db)
  await sql`insert into file_blob (key, body) values ('org_home/ag_bucketag/abc', ${Buffer.from('was in the database')})`.execute(db)
  await db.insertInto('chat_file').values({ agent_id: 'ag_bucketag', name: 'old.txt', media_type: 'text/plain', body: Buffer.from('was in chat_file') }).execute()

  assert.equal(await chatFiles.moveBodies(), 2)

  assert.equal(bucket.get('/files/org_home/ag_bucketag/abc')?.toString(), 'was in the database')
  assert.equal((await sql<{ n: number }>`select count(*)::int as n from file_blob`.execute(db)).rows[0]?.n, 0)
  assert.deepEqual([...bucket.values()].map(String).sort(), ['was in chat_file', 'was in the database'])
  assert.equal(await chatFiles.moveBodies(), 0)
  server.close()
})
