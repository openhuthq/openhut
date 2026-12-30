import type { IncomingMessage, ServerResponse } from 'node:http'
import * as z from 'zod/mini'
import { log } from '../platform/events.ts'
import { settings } from '../platform/settings.ts'

const ChatRequest = z.object({
  model: z.optional(z.string()),
  stream: z.optional(z.boolean()),
  messages: z.optional(z.array(z.object({ role: z.optional(z.string()), content: z.optional(z.unknown()) }))),
  tools: z.optional(z.array(z.object({ name: z.optional(z.string()), function: z.optional(z.object({ name: z.optional(z.string()) })) }))),
})
const DirectCall = z.object({ tool: z.string(), args: z.optional(z.record(z.string(), z.unknown())) })
const USAGE = { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 }

export function testModel({ path, body, res }: { path: string; body: unknown; res: ServerResponse }): void {
  if (path.endsWith('/models')) {
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ object: 'list', data: [{ id: 'openhut-test', object: 'model', context_length: 200000 }] }))
    return
  }
  const request = z.safeParse(ChatRequest, body).data ?? {}
  const messages = request.messages ?? []
  const last = messages.at(-1) ?? {}
  const toolNames = (request.tools ?? []).map((tool) => tool.function?.name ?? tool.name).filter((name) => name !== undefined)
  const callTool = toolNames.find((name) => name.endsWith('call_tool'))
  log.info({ event: 'test_llm.request', messages: messages.length, lastRole: last.role, tools: toolNames.length, callTool })
  const quiet = messages.some((message) => message.role === 'tool') && messages.some((message) => message.role === 'user' && asText(message.content).includes('then go quiet'))
  const reply = quiet ? {} : replyTo({ last, callTool, shell: toolNames.find((name) => name === 'terminal' || name === 'Bash'), schedule: toolNames.find((name) => name.endsWith('__routine') || name === 'routine'), names: toolNames })
  const base = { id: `cmpl-${Date.now()}`, created: Math.floor(Date.now() / 1000), model: request.model ?? 'openhut-test' }
  const calls = reply.tools ?? (reply.tool ? [reply.tool] : [])
  const toolCalls = calls.length ? calls.map((tool, index) => ({ id: `call_${Date.now()}_${index}`, type: 'function', function: { name: tool.name, arguments: tool.args } })) : undefined
  const cut = asText(last.content).includes('get cut off') || messages.some((message) => asText(message.content).includes('always cut off'))
  const ended = toolCalls ? 'tool_calls' : 'stop'
  const finish = cut ? 'length' : ended
  if (request.stream) {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
    const think = Number(/\bthink:\s*(\d+)/i.exec(lastText(last.content))?.[1] ?? 0)
    const slow = Number(/\bslow:\s*(\d+)/i.exec(lastText(last.content))?.[1] ?? 0)
    if ((slow || think) && reply.content && last.role === 'user') return void streamSlowly({ res, base, text: reply.content, seconds: Math.min(slow, 120), wait: Math.min(think, 120) })
    const delta = { role: 'assistant', ...(reply.content && { content: reply.content }), ...(toolCalls && { tool_calls: toolCalls.map((call, index) => ({ index, ...call })) }) }
    res.write(`data: ${JSON.stringify({ ...base, object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason: null }] })}\n\n`)
    res.write(`data: ${JSON.stringify({ ...base, object: 'chat.completion.chunk', choices: [{ index: 0, delta: {}, finish_reason: finish }], usage: USAGE })}\n\n`)
    res.end('data: [DONE]\n\n')
    return
  }
  const message = { role: 'assistant', content: reply.content ?? null, ...(toolCalls && { tool_calls: toolCalls }) }
  res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ...base, object: 'chat.completion', choices: [{ index: 0, message, finish_reason: finish }], usage: USAGE }))
}

export function testAnthropic({ req, body, res }: { req: IncomingMessage; body: unknown; res: ServerResponse }): void {
  const seat = settings.seatToken()
  if (!seat || req.headers.authorization !== `Bearer ${seat}`) {
    res.writeHead(401, { 'content-type': 'application/json' }).end(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'Invalid bearer token' } }))
    return
  }
  const request = z.safeParse(ChatRequest, body).data ?? {}
  const text = `ECHO: ${asText(request.messages?.at(-1)?.content).slice(-200)}`
  const reset = Math.floor(Date.now() / 1000) + 3600
  res.writeHead(200, { 'content-type': 'application/json', 'anthropic-ratelimit-unified-5h-utilization': '0.12', 'anthropic-ratelimit-unified-5h-reset': String(reset), 'anthropic-ratelimit-unified-7d-utilization': '0.34', 'anthropic-ratelimit-unified-7d-reset': String(reset) })
    .end(JSON.stringify({ id: `msg_${Date.now()}`, type: 'message', role: 'assistant', model: request.model ?? 'openhut-test', content: [{ type: 'text', text }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 10, output_tokens: 10 } }))
}

async function streamSlowly({ res, base, text, seconds, wait }: { res: ServerResponse; base: object; text: string; seconds: number; wait: number }): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, wait * 1000))
  const words = text.split(/(?<= )/)
  const chunk = (delta: object, finish: string | null) => res.write(`data: ${JSON.stringify({ ...base, object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`)
  chunk({ role: 'assistant' }, null)
  for (const word of words) {
    if (res.destroyed) return
    chunk({ content: word }, null)
    await new Promise((resolve) => setTimeout(resolve, (seconds * 1000) / words.length))
  }
  chunk({}, 'stop')
  res.end('data: [DONE]\n\n')
}

function through({ callTool, tool, args }: { callTool: string; tool: string; args: unknown }): { name: string; args: string } {
  const given = typeof args === 'object' && args !== null ? args as Record<string, unknown> : {}
  return { name: callTool, args: JSON.stringify({ description: typeof given.description === 'string' ? given.description : 'Run an OpenHut tool for the test', name: tool, arguments: given }) }
}

function replyTo({ last, callTool, shell, schedule, names }: { last: { role?: string; content?: unknown }; callTool: string | undefined; shell: string | undefined; schedule: string | undefined; names: string[] }): { content?: string; tool?: { name: string; args: string }; tools?: { name: string; args: string }[] } {
  if (last.role === 'tool') return { content: `TOOL RESULT: ${asText(last.content).slice(0, 20_000)}` }
  if (asText(last.content).startsWith('Name this conversation')) return { content: 'Test thread' }
  const routine = /Routine rt_\w+: time for "([^"]+)"/.exec(asText(last.content))?.[1]
  if (routine) return { content: `ROUTINE RAN: ${routine}` }
  const wanted = /routine:\s*(\{[\s\S]+\})\s*$/i.exec(lastText(last.content))?.[1]
  if (wanted && schedule) return { tool: { name: schedule, args: wanted } }
  if (wanted && callTool) return { tool: through({ callTool, tool: 'routine', args: JSON.parse(wanted) }) }
  const call = ({ tool, args }: z.infer<typeof DirectCall>): { name: string; args: string } | undefined => {
    const name = names.find((each) => each.endsWith(tool))
    if (name) return { name, args: JSON.stringify(args ?? {}) }
    return callTool ? through({ callTool, tool, args }) : undefined
  }
  const many = z.safeParse(z.array(DirectCall), jsonOf(/calls:\s*(\[[\s\S]+\])\s*$/i.exec(lastText(last.content))?.[1])).data
  const found = many?.flatMap((each) => call(each) ?? [])
  if (found?.length) return { tools: found }
  const direct = DirectCall.safeParse(jsonOf(/call:\s*(\{[\s\S]+\})\s*$/i.exec(lastText(last.content))?.[1])).data
  const named = direct && call(direct)
  if (named) return { tool: named }
  const sql = /sql:\s*([\s\S]+?)\s*$/i.exec(asText(last.content))?.[1]
  if (sql && callTool) return { tool: { name: callTool, args: JSON.stringify({ description: 'Look up the data the user asked for', name: 'postgres_query', arguments: { sql } }) } }
  const command = /browser:\s*([a-z][a-z -]*(?:\s+[^\s'"`$;&|<>\\]+)*)\s*"?\s*$/i.exec(lastText(last.content))?.[1]
  if (command && shell) return { tool: { name: shell, args: JSON.stringify({ command: `agent-browser ${command}`, description: 'Use the browser' }) } }
  const card = /\bcard:\s*([\w -]+?)\s*(?:now\b|$)/im.exec(asText(last.content))?.[1]
  if (card) return { content: cardReply(card) }
  const said = asText(last.content)
  const wake = said.indexOf('[OpenHut asks:')
  return { content: `ECHO: ${wake < 0 ? said.slice(-200) : said.slice(wake, wake + 2000)}` }
}

function cardReply(title: string): string {
  const lines = [{ op: 'add', path: '/root', value: 'card' }, { op: 'add', path: '/elements/card', value: { type: 'Card', props: { title }, children: ['fields'] } },
    { op: 'add', path: '/elements/fields', value: { type: 'Fields', props: {}, children: ['size', 'region'] } },
    { op: 'add', path: '/elements/size', value: { type: 'Field', props: { label: 'Size', value: 's-2vcpu-4gb' } } },
    { op: 'add', path: '/elements/region', value: { type: 'Field', props: { label: 'Region', value: 'fra1' } } }]
  return `Here it is.\n\n\`\`\`spec\n${lines.map((line) => JSON.stringify(line)).join('\n')}\n\`\`\`\n`
}

function lastText(content: unknown): string {
  return Array.isArray(content) ? asText(content.filter((part: unknown) => typeof part === 'object' && part !== null && 'text' in part).slice(-1)) : asText(content)
}

function asText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content.map((part: unknown) => typeof part === 'object' && part !== null && 'text' in part && typeof part.text === 'string' ? part.text : '').join(' ')
}

function jsonOf(raw: string | undefined): unknown {
  try { return raw ? JSON.parse(raw) : undefined } catch { return undefined }
}
