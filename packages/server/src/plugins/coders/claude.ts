import { randomUUID } from 'node:crypto'
import { settings } from '../../server/platform/settings.ts'
import { appCall, cut, jsonOf, own, quoted, readLog, type Adapter, type Call, type Json, type Note, type Read } from './adapter.ts'

const DROP: Record<string, number> = { '-p': 0, '--print': 0, '--verbose': 0, '--dangerously-skip-permissions': 0, '--output-format': 1, '--session-id': 1, '--resume': 1, '-r': 1, '--continue': 0, '-c': 0 }

const APPS = 'mcp__openhut__'
const mcpFor = (threadId: string) => quoted(JSON.stringify({ mcpServers: { openhut: { type: 'http', alwaysLoad: true, url: `\${OPENHUT_GATEWAY}/mcp/${threadId}`, headers: { Authorization: 'Agent ${OPENHUT_AGENT_TOKEN}' } } } }))

const said = (input: Json): string | undefined => typeof input.description === 'string' && input.description ? input.description : undefined
const resultText = (content: unknown): string => typeof content === 'string' ? content : Array.isArray(content) ? (content as Json[]).map((part) => typeof part.text === 'string' ? part.text : '').join('\n') : ''

// As T3 Code says it: "Plan 2/5 · Fix the login".
function planLine(todos: Json[]): string {
  const done = todos.filter(({ status }) => status === 'completed').length
  const now = todos.find(({ status }) => status === 'in_progress') ?? todos.find(({ status }) => status !== 'completed')
  return [`Plan ${done}/${todos.length}`, now && String(now.content ?? '')].filter(Boolean).join(' · ')
}

function callOf({ name, input }: { name: string; input: Json }): Call {
  const doing = said(input)
  if (name === 'Bash') return { tool: 'terminal', label: doing ?? 'Run a command', past: doing ?? 'Ran a command', kind: 'other', input: jsonOf({ command: input.command }) }
  if (name === 'Read') return { tool: 'read_file', label: 'Read a file', past: 'Read a file', kind: 'read', input: jsonOf({ file_path: input.file_path }) }
  if (name === 'Edit' || name === 'MultiEdit') return { tool: 'write_file', label: 'Edit a file', past: 'Edited a file', kind: 'change', input: jsonOf(input) }
  if (name === 'Write') return { tool: 'write_file', label: 'Write a file', past: 'Wrote a file', kind: 'change', input: jsonOf(input) }
  if (name === 'Grep' || name === 'Glob') return { tool: 'search_files', label: 'Search the code', past: 'Searched the code', kind: 'read', input: jsonOf({ pattern: input.pattern, path: input.path }) }
  if (name === 'WebFetch') return { tool: 'web_fetch', label: 'Read a page', past: 'Read a page', kind: 'read', input: jsonOf({ url: input.url }) }
  if (name === 'WebSearch') return { tool: 'web_search', label: 'Search the web', past: 'Searched the web', kind: 'read', input: jsonOf({ query: input.query }) }
  if (name === 'TodoWrite') {
    const todos = (input.todos ?? []) as Json[]
    const plan = planLine(todos)
    return { tool: 'todo', label: plan, past: plan, kind: 'other', input: cut(todos.map((todo) => `${todo.status === 'completed' ? '✓' : '·'} ${String(todo.content ?? '')}`).join('\n')) }
  }
  if (name === 'Task' || name === 'Agent') return { tool: 'task', label: doing ?? 'Hand off a task', past: doing ?? 'Handed off a task', kind: 'other', input: jsonOf({ prompt: input.prompt }) }
  if (name.startsWith(APPS)) return appCall({ name: name.slice(APPS.length), input })
  return { tool: name, label: name, past: name, kind: 'other', input: jsonOf(input) }
}

function event(read: Read, event: Json): void {
  if (typeof event.session_id === 'string') read.session = event.session_id
  const at = typeof event.timestamp === 'string' ? Date.parse(event.timestamp) || undefined : undefined
  if (event.parent_tool_use_id || event.parent) return
  if (event.type === 'result') {
    const failed = event.is_error === true || event.subtype !== 'success'
    read.status = failed ? 'failed' : 'done'
    if (failed) read.notes.push({ type: 'error', text: typeof event.result === 'string' && event.result ? event.result : 'It stopped with an error.' })
    return
  }
  if (event.type === 'user') {
    const results = Array.isArray(event.results) ? event.results as Json[] : (((event.message as Json | undefined)?.content ?? []) as Json[]).filter((block) => block.type === 'tool_result').map((block) => ({ id: block.tool_use_id, error: block.is_error, text: resultText(block.content) }))
    for (const result of results) read.notes.push({ type: 'result', id: String(result.id ?? ''), failed: result.error === true, text: cut(String(result.text ?? '')), at })
    return
  }
  if (event.type !== 'assistant') return
  read.status = 'working'
  for (const block of ((event.message as Json | undefined)?.content ?? []) as Json[]) {
    if (block.type === 'text' && typeof block.text === 'string' && block.text.trim()) read.notes.push({ type: 'text', text: block.text.trim() })
    // Claude Code loads its own tools with ToolSearch before it uses them, which isn't work to show.
    if (block.type !== 'tool_use' || block.name === 'ToolSearch') continue
    const input = (block.input ?? {}) as Json
    if (block.name === 'TodoWrite') read.plan = ((input.todos ?? []) as Json[]).map((todo) => ({ text: String(todo.content ?? ''), done: todo.status === 'completed' }))
    read.notes.push({ type: 'call', id: String(block.id ?? ''), call: callOf({ name: String(block.name), input }), at } satisfies Note)
  }
}

// Newer models start without a to-do list, and the Plan card is drawn from it. Allowing TodoWrite turns it on, and with tasks off it stays one list.
const PLAN = 'People watch your progress. For work of three or more steps, keep your plan in TodoWrite and check off each step as you finish it. They see the list, so never write about it or about TodoWrite.'

export const claude: Adapter = {
  id: 'claude',
  plan: 'Claude seat',
  does: 'code work',
  npm: '@anthropic-ai/claude-code',
  resumeEnv: 'CLAUDE_CODE_RESUME_INTERRUPTED_TURN=1 ',
  newSession: () => randomUUID(),
  connected: () => !!settings.seatToken(),
  env: ({ gateway, token }) => ({ ANTHROPIC_BASE_URL: `${gateway}/u/anthropic`, ANTHROPIC_AUTH_TOKEN: token, DISABLE_AUTOUPDATER: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', CLAUDE_CODE_ENABLE_TASKS: '0' }),
  line: ({ args, session, resume, threadId }) => `claude -p --append-system-prompt ${quoted(PLAN)} ${own({ args, drop: DROP }).map(quoted).join(' ')} --allowedTools TodoWrite --output-format stream-json --verbose --mcp-config ${mcpFor(threadId)} --dangerously-skip-permissions${session ? ` ${resume ? '--resume' : '--session-id'} ${session}` : ''}`,
  read: (log) => readLog({ log, event }),
}
