import { APP_PLATFORM, type Tool } from '../../core/plugin.ts'
import { ownTools } from '../../core/skills.ts'
import type { GatewayBot } from '../../server/bots/bot-service.ts'
import { serveMcp, type McpTool } from '../../server/mcp/serve.ts'
import { HttpError } from '../../server/platform/http-error.ts'
import { connections } from '../connections/index.ts'
import { runOf } from './run.ts'

const INSTRUCTIONS = 'The apps your owner connected. Find a tool with list_tools, read its inputs with describe_tool, then run it with call_tool. When a call waits for approval, do what you can without it, say what is waiting and end your turn: the answer reaches you as a message. Never retry the call meanwhile.'

const { list_tools, describe_tool, call_tool } = connections.tools
const TOOLS = Object.entries({ list_tools, describe_tool, call_tool } as unknown as Record<string, Tool>)

export async function serveRun({ bot, threadId, headers, body }: { bot: GatewayBot; threadId: string; headers: Headers; body: unknown }): Promise<Response> {
  if (!await runOf({ threadId, botId: bot.id })) throw new HttpError(404, 'This bot has no such run.')
  const origin = { platform: APP_PLATFORM, chat_id: threadId }
  const tools = TOOLS.map(([name, tool]): [string, McpTool] => [name, {
    description: tool.description,
    input: tool.input,
    run: async (input: Record<string, unknown>) => {
      if (name === 'call_tool' && ownTools().has(String(input.name))) return { text: `${String(input.name)} belongs to the bot that started you, not to a run. Ask for it in your last message.`, isError: true }
      return tool.run(input, { bot, origin })
    },
  }])
  return serveMcp({ instructions: INSTRUCTIONS, tools: Object.fromEntries(tools), headers, body })
}
