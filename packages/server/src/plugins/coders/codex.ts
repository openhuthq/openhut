import { commandOf } from '@openhut/common/threads/summary.ts'
import { settings } from '../../server/platform/settings.ts'
import { appCall, cut, jsonOf, quoted, readLog, type Adapter, type Call, type Json, type Read } from './adapter.ts'

const DROP = new Set(['exec', '--search', '--json', '--skip-git-repo-check', '--dangerously-bypass-approvals-and-sandbox'])

const flagsOf = (gateway: string) => [
  'model_provider=openhut', 'model_providers.openhut.name=OpenHut', `model_providers.openhut.base_url=${gateway}/u/codex`,
  'model_providers.openhut.env_key=CODEX_API_KEY', 'model_providers.openhut.wire_api=responses',
  'model_providers.openhut.http_headers.x-openai-actor-authorization=openhut',
].map((flag) => `-c ${flag}`).join(' ')

const appsFor = (threadId: string) => `-c mcp_servers.openhut.url=$OPENHUT_GATEWAY/mcp/${threadId} -c mcp_servers.openhut.bearer_token_env_var=OPENHUT_AGENT_TOKEN`

function callOf(item: Json): Call | undefined {
  if (item.type === 'command_execution') return { tool: 'terminal', label: 'Run a command', past: 'Ran a command', kind: 'other', input: jsonOf({ command: commandOf(String(item.command ?? '')) }) }
  if (item.type === 'file_change') return { tool: 'write_file', label: 'Edit files', past: 'Edited files', kind: 'change', input: jsonOf({ files: ((item.changes ?? []) as Json[]).map((change) => String(change.path ?? '')).join(', ') }) }
  if (item.type === 'mcp_tool_call' && item.server === 'openhut') return appCall({ name: String(item.tool ?? ''), input: (item.arguments ?? {}) as Json })
  if (item.type === 'mcp_tool_call') return { tool: String(item.tool ?? 'tool'), label: `Use ${String(item.tool ?? 'a tool')}`, past: `Used ${String(item.tool ?? 'a tool')}`, kind: 'other', input: jsonOf((item.arguments ?? {}) as Json) }
  if (item.type === 'web_search') return { tool: 'web_search', label: 'Search the web', past: 'Searched the web', kind: 'read', input: jsonOf({ query: item.query }) }
  return undefined
}

function event(read: Read, event: Json): void {
  // Codex reports each retry as an error and then carries on. A lost connection ends with turn.failed.
  if (event.type === 'error' && String(event.message).startsWith('Reconnecting')) return
  if (event.type === 'thread.started' && typeof event.thread_id === 'string') read.session = event.thread_id
  if (event.type === 'turn.started') read.status = 'working'
  if (event.type === 'turn.completed') read.status = 'done'
  if (event.type === 'turn.failed' || event.type === 'error') {
    read.status = 'failed'
    const error = (event.error ?? {}) as Json
    read.notes.push({ type: 'error', text: String(error.message ?? event.message ?? 'It stopped with an error.') })
  }
  const item = event.item as Json | undefined
  if (!item || (event.type !== 'item.started' && event.type !== 'item.completed' && event.type !== 'item.updated')) return
  const done = event.type === 'item.completed'
  if (item.type === 'todo_list') read.plan = ((item.items ?? []) as Json[]).map((each) => ({ text: String(each.text ?? ''), done: each.completed === true }))
  if (event.type === 'item.updated') return
  if (item.type === 'agent_message' && done && typeof item.text === 'string' && item.text.trim()) read.notes.push({ type: 'text', text: item.text.trim() })
  const call = callOf(item)
  if (!call) return
  const id = String(item.id ?? '')
  read.notes.push({ type: 'call', id, call })
  if (done) read.notes.push({ type: 'result', id, failed: item.status === 'failed' || (typeof item.exit_code === 'number' && item.exit_code !== 0), text: cut(String(item.aggregated_output ?? '')) })
}

export const codex: Adapter = {
  id: 'codex',
  plan: 'ChatGPT plan',
  does: 'code work or images',
  npm: '@openai/codex',
  tip: 'For images, ask it to save the file, then attach it with MEDIA:<path>. Good for a second opinion on a change the other coder made.',
  connected: () => !!settings.codexTokens(),
  env: ({ gateway, token }) => ({ CODEX_FLAGS: flagsOf(gateway), OPENAI_API_KEY: token, CODEX_API_KEY: token }),
  line: ({ args, session, resume, threadId }) => `codex $CODEX_FLAGS ${appsFor(threadId)} --search exec --json --skip-git-repo-check --dangerously-bypass-approvals-and-sandbox ${resume ? `resume ${session} ` : ''}${args.filter((arg) => !DROP.has(arg)).map(quoted).join(' ')}`,
  read: (log) => readLog({ log, event }),
}
