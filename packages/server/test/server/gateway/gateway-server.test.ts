import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer, type AddressInfo } from 'node:net'
import { gatewayServer, toolList } from '../../../src/server/gateway/gateway-server.ts'

const granted = [{ name: 'excalidraw_draw', connection: { id: 'cn_abcd1234', kind: 'excalidraw' as const, name: 'Excalidraw' }, spec: { name: 'draw', description: 'Draw a diagram.', schema: {} } }]

test('list_tools finds a connection by its kind or its name, whatever the capitals', () => {
  for (const connection of [undefined, 'excalidraw', 'Excalidraw', ' EXCALIDRAW ']) assert.match(toolList({ granted, connection }), /^excalidraw_draw \[Excalidraw, cn_abcd1234\]: Draw a diagram\.$/)
})

test('an unknown connection is told apart from having no connection at all', () => {
  assert.equal(toolList({ granted, connection: 'linear' }), 'No connection named linear. Leave connection out to list every tool.')
  assert.equal(toolList({ granted: [], connection: 'linear' }), 'No tools: nobody has granted this bot a connection yet.')
})

test('the gateway refuses to start on a port something else holds', async () => {
  const squatter = createServer().listen(0, '0.0.0.0')
  await once(squatter, 'listening')
  await assert.rejects(gatewayServer.start({ port: (squatter.address() as AddressInfo).port }), { code: 'EADDRINUSE' })
  squatter.close()
})
