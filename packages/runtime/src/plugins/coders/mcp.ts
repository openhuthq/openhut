import type { IncomingMessage, ServerResponse } from 'node:http'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { APP_PLATFORM, type Tool } from '../../core/plugin.ts'
import { ownTools } from '../../core/skills.ts'
import type { GatewayAgent } from '../../server/agents/agent-service.ts'
import { HttpError } from '../../server/platform/http-error.ts'
import { connections } from '../connections/index.ts'
import { runOf } from './run.ts'

const INSTRUCTIONS = 'The apps your owner connected. Find a tool with list_tools, read its inputs with describe_tool, then run it with call_tool. When a call waits for approval, do what you can without it, say what is waiting and end your turn: the answer reaches you as a message. Never retry the call meanwhile.'

const { list_tools, describe_tool, call_tool } = connections.tools
const TOOLS: Record<string, Tool> = { list_tools, describe_tool, call_tool } as unknown as Record<string, Tool>

export async function serveMcp({ agent, threadId, req, res, body }: { agent: GatewayAgent; threadId: string; req: IncomingMessage; res: ServerResponse; body: unknown }): Promise<void> {
  if (!await runOf({ threadId, agentId: agent.id })) throw new HttpError(404, 'This agent has no such run.')
  const server = new McpServer({ name: 'openhut', version: '1' }, { instructions: INSTRUCTIONS })
  const origin = { platform: APP_PLATFORM, chat_id: threadId }
  for (const [name, tool] of Object.entries(TOOLS)) {
    server.registerTool(name, { description: tool.description, inputSchema: tool.input }, async (input: Record<string, unknown>) => {
      if (name === 'call_tool' && ownTools().has(String(input.name))) return said({ text: `${String(input.name)} belongs to the agent that started you, not to a run. Ask for it in your last message.`, isError: true })
      const result = await tool.run(input, { agent, origin })
      return said(typeof result === 'string' ? { text: result, isError: false } : result)
    })
  }
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  res.on('close', () => void server.close())
  await server.connect(transport)
  await transport.handleRequest(req, res, body)
}

const said = ({ text, isError }: { text: string; isError: boolean }) => ({ content: [{ type: 'text' as const, text }], isError })
