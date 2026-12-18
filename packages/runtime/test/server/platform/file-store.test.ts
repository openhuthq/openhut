import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { Kysely, PGliteDialect } from 'kysely'
import type { Database } from '../../../src/server/platform/db-schema.ts'
import { dbStore, s3Store, sign, type FileStore, type S3 } from '../../../src/server/platform/file-store.ts'

async function behaves(store: FileStore): Promise<void> {
  const body = Buffer.from([0, 1, 2, 255])
  assert.equal(await store.get('ag_x/th_y/a.png'), null)
  await store.put('ag_x/th_y/a.png', body)
  assert.deepEqual(await store.get('ag_x/th_y/a.png'), body)
  await store.put('ag_x/th_y/a.png', Buffer.from('again'))
  assert.equal((await store.get('ag_x/th_y/a.png'))?.toString(), 'again')
  await store.remove('ag_x/th_y/a.png')
  await store.remove('ag_x/th_y/a.png')
  assert.equal(await store.get('ag_x/th_y/a.png'), null)
  await assert.rejects(store.put('../escape', body), /isn't a file name/)
}

test('database store', async () => {
  const db = new Kysely<Database>({ dialect: new PGliteDialect({ pglite: new PGlite() }) })
  await behaves(dbStore(db))
  await db.destroy()
})

test('S3 store against a server that checks each signature', async () => {
  const keys: S3 = { endpoint: '', bucket: 'files', accessKeyId: 'AKID', secretAccessKey: 'secret' }
  const objects = new Map<string, Buffer>()
  const server = createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk)).on('end', () => {
      const payload = Buffer.concat(chunks)
      const url = new URL(req.url ?? '/', `http://${req.headers.host}`)
      const expected = sign({ s3: keys, method: req.method ?? '', url, payload, headers: {}, now: new Date(`${String(req.headers['x-amz-date']).replace(/(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z/, '$1-$2-$3T$4:$5:$6Z')}`) })
      if (req.headers.authorization !== expected.authorization) return res.writeHead(403).end('SignatureDoesNotMatch')
      const found = objects.get(url.pathname)
      if (req.method === 'PUT') objects.set(url.pathname, payload)
      if (req.method === 'DELETE') objects.delete(url.pathname)
      if (req.method === 'GET' && !found) return res.writeHead(404).end()
      res.writeHead(req.method === 'DELETE' ? 204 : 200).end(req.method === 'GET' ? found : undefined)
    })
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const address = server.address()
  keys.endpoint = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`
  await behaves(s3Store(keys))
  server.close()
})

test('the signature matches AWS\'s published S3 example', () => {
  const s3: S3 = { endpoint: '', bucket: '', accessKeyId: 'AKIAIOSFODNN7EXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', region: 'us-east-1' }
  const headers = sign({ s3, method: 'GET', url: new URL('https://examplebucket.s3.amazonaws.com/test.txt'), payload: Buffer.alloc(0), headers: { Range: 'bytes=0-9' }, now: new Date('2013-05-24T00:00:00Z') })
  assert.equal(headers.authorization, 'AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request,SignedHeaders=host;range;x-amz-content-sha256;x-amz-date,Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41')
})
