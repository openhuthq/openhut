import { X509Certificate } from 'node:crypto'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { connect as tlsConnect, createServer as createTlsServer } from 'node:tls'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { migrate } from '../../../src/server/platform/db.ts'
import { vaultCa } from '../../../src/server/gateway/vault-ca.ts'

await migrate()

test('vaultCa generates a persistent Root CA and mints trusted SAN leaf certs', async () => {
  vaultCa.resetForTests()
  const rootPem = await vaultCa.certPem()
  const rootX509 = new X509Certificate(rootPem)
  assert.equal(rootX509.ca, true)
  assert.match(rootX509.subject, /OpenHut Vault Root CA/)

  // Persists across cache reset
  vaultCa.resetForTests()
  assert.equal(await vaultCa.certPem(), rootPem)

  const leaf = await vaultCa.leafFor('phab.company.com')
  const leafX509 = new X509Certificate(leaf.cert)
  assert.equal(leafX509.ca, false)
  assert.equal(leafX509.checkHost('phab.company.com'), 'phab.company.com')
  assert.equal(leafX509.checkHost('evil.example.com'), undefined)
  assert.equal(leafX509.verify(rootX509.publicKey), true)

  // Real TLS handshake verified against vaultCa.bundlePem()
  const server = createTlsServer({ key: leaf.key, cert: leaf.cert }, (socket) => {
    socket.end('hello-tls')
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const port = (server.address() as AddressInfo).port
    const ca = await vaultCa.bundlePem()
    const reply = await new Promise<string>((resolve, reject) => {
      const client = tlsConnect({ host: '127.0.0.1', port, servername: 'phab.company.com', ca, rejectUnauthorized: true })
      const chunks: Buffer[] = []
      client.on('data', (c) => chunks.push(c as Buffer))
      client.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
      client.on('error', reject)
    })
    assert.equal(reply, 'hello-tls')
  } finally {
    server.close()
  }
})
