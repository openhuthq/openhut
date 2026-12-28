import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import * as z from 'zod'
import { log } from '../platform/events.ts'
import { HttpError, messageOf } from '../platform/http-error.ts'
import type { ToolAnnotations, ToolResult } from '../integrations/connector.ts'

export type McpTool = { description: string; input: z.ZodRawShape; annotations?: ToolAnnotations; run: (input: never) => Promise<string | ToolResult> }

export async function serveMcp({ instructions, tools, headers, body }: { instructions: string; tools: Record<string, McpTool>; headers: Headers; body: unknown }): Promise<Response> {
  const server = new McpServer({ name: 'openhut', version: '1' }, { instructions })
  for (const [name, tool] of Object.entries(tools)) {
    server.registerTool(name, { description: tool.description, inputSchema: z.strictObject(tool.input), annotations: tool.annotations }, async (input: unknown) => {
      const result = await tool.run(input as never).catch((err: unknown) => failed({ name, err }))
      const { text, isError } = typeof result === 'string' ? { text: result, isError: false } : result
      return { content: [{ type: 'text' as const, text }], isError }
    })
  }
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  try {
    await server.connect(transport)
    const request = new Request('http://openhut/mcp', { method: 'POST', headers })
    const answer = await transport.handleRequest(request, { parsedBody: body })
    return new Response(await answer.text(), { status: answer.status, headers: { 'content-type': answer.headers.get('content-type') ?? 'application/json', 'cache-control': 'no-store' } })
  } finally {
    await server.close()
  }
}

function failed({ name, err }: { name: string; err: unknown }): ToolResult {
  if (err instanceof HttpError && err.status < 500) return { text: err.message, isError: true }
  log.error({ event: 'mcp.tool_failed', tool: name, error: messageOf(err) })
  return { text: 'That didn’t work. Try again in a moment.', isError: true }
}
