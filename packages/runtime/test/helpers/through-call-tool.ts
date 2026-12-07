import type { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { GENERIC, ownTools } from '../../src/core/skills.ts'

export function throughCallTool(client: Client): Client {
  const call = client.callTool.bind(client)
  client.callTool = (params, ...rest) => {
    if (GENERIC.has(params.name)) return call(params, ...rest)
    const { origin, ...args } = params.arguments ?? {}
    const asks = ownTools().get(params.name)?.tool.input.description !== undefined
    return call({ name: 'call_tool', arguments: { description: args.description ?? (asks ? undefined : 'Run it for the test'), name: params.name, arguments: args, ...origin !== undefined && { origin } } }, ...rest)
  }
  return client
}
