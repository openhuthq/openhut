import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mcp } from '../../../../src/server/integrations/mcp/mcp.ts'

const SERVER = `
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
const server = new McpServer({ name: 'fake', version: '1' })
for (const name of ['create_view', 'export_to_excalidraw']) server.registerTool(name, { description: name }, async () => ({ content: [{ type: 'text', text: name + ' ran' }] }))
await server.connect(new StdioServerTransport())
`

test('a hidden tool is neither listed nor callable', async () => {
  const connector = mcp.connector({ stdio: () => ({ command: process.execPath, args: ['--input-type=module', '-e', SERVER], cwd: process.cwd() }), redirectUrl: () => '', hide: ['create_view'] })
  const ctx = { config: {}, refresh: async () => ({}) }
  assert.deepEqual((await connector.tools(ctx)).map((tool) => tool.name), ['export_to_excalidraw'])
  assert.equal((await connector.call({ ...ctx, tool: 'create_view', args: {} })).isError, true)
  assert.deepEqual(await connector.call({ ...ctx, tool: 'export_to_excalidraw', args: {} }), { text: 'export_to_excalidraw ran', isError: false })
})

test('a server address that does not resolve says so in a sentence, not a DNS error', async () => {
  await assert.rejects(mcp.probe({ url: 'https://no-such-host.invalid/mcp', headers: undefined }), { message: 'Couldn’t find that server. Check the address.' })
})

const lan = Object.values((await import('node:os')).networkInterfaces()).flat().find((each) => each?.family === 'IPv4' && !each.internal)?.address

test('an address nothing answers on says to check the address and that the server is running', async () => {
  await assert.rejects(mcp.probe({ url: 'http://localhost:1/mcp', headers: undefined }), { message: 'Couldn’t connect to localhost:1. Check the address and that the server is running.' })
  if (lan) await assert.rejects(mcp.probe({ url: `http://${lan}:45678/mcp`, headers: undefined }), { message: `Couldn’t connect to ${lan}:45678. Check the address and that the server is running.` })
})

test('a local address says OpenHut never connects there', async () => {
  await assert.rejects(mcp.probe({ url: 'http://localhost:45678/mcp', headers: undefined }), { message: 'Couldn’t connect to localhost:45678. OpenHut doesn’t connect to this computer, its agents or local addresses. Use the server’s public address.' })
})

test('only a 401 or 403 counts as asking for a sign-in', { skip: !lan }, async () => {
  const { createServer } = await import('node:http')
  for (const [status, asked] of [[401, true], [403, true], [500, false]] as const) {
    const server = createServer((_req, res) => res.writeHead(status).end()).listen(0, '0.0.0.0')
    await new Promise((resolve) => server.once('listening', resolve))
    const err = await mcp.probe({ url: `http://${lan}:${(server.address() as { port: number }).port}/mcp`, headers: undefined }).catch((e: unknown) => e)
    server.close()
    assert.equal(mcp.askedForSignIn(err), asked, String(status))
  }
})
