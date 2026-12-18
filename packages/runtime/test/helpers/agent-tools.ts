import * as z from 'zod'
import { db } from '../../src/server/platform/db.ts'
import { plugins } from '../../src/core/plugins.ts'
import { GENERIC, ownTools } from '../../src/core/skills.ts'

type Args = Record<string, unknown>
const ASKING = new Set(['channel', 'connect', 'send_card'])

export type ToolCall = { content: { type: 'text'; text: string }[]; isError?: boolean }

export async function agentTools(agentId: string) {
  const agent = await db.selectFrom('agent').select(['id', 'owner_id', 'net', 'profile']).where('id', '=', agentId).executeTakeFirstOrThrow()
  const tools = new Map(plugins().flatMap((plugin) => Object.entries(plugin.tools ?? {})).filter(([name]) => GENERIC.has(name)))
  const raw = async (name: string, args: Args): Promise<ToolCall> => {
    const tool = tools.get(name)
    if (!tool) return { content: [{ type: 'text', text: `No tool ${name}.` }], isError: true }
    const { origin, ...input } = args
    const parsed = z.object(tool.input).passthrough().safeParse(input)
    if (!parsed.success) return { content: [{ type: 'text', text: parsed.error.message }], isError: true }
    const result = await tool.run(parsed.data as never, { agent, origin }).catch((err: Error) => ({ text: err.message, isError: true }))
    const { text, isError } = typeof result === 'string' ? { text: result, isError: false } : result
    return { content: [{ type: 'text', text }], isError }
  }
  return {
    callTool({ name, arguments: args = {} }: { name: string; arguments?: Args }): Promise<ToolCall> {
      if (GENERIC.has(name)) return raw(name, args)
      const { origin, ...rest } = args
      const asks = ASKING.has(name)
      return raw('call_tool', { description: rest.description ?? (asks ? undefined : 'Run it for the test'), name, arguments: rest, ...origin !== undefined && { origin } })
    },
    async listTools() {
      return { tools: [...tools.keys()].map((name) => ({ name })) }
    },
  }
}
