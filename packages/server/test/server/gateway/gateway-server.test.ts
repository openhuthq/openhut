import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer, type AddressInfo } from 'node:net'
import { gatewayServer } from '../../../src/server/gateway/gateway-server.ts'

test('the gateway refuses to start on a port something else holds', async () => {
  const squatter = createServer().listen(0, '0.0.0.0')
  await once(squatter, 'listening')
  await assert.rejects(gatewayServer.start({ port: (squatter.address() as AddressInfo).port }), { code: 'EADDRINUSE' })
  squatter.close()
})
