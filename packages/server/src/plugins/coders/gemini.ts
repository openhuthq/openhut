import { cut, jsonOf, own, quoted, readLog, type Adapter, type Call, type Json, type Note, type Read } from './adapter.ts'

export const GEMINI_MODELS = ['auto', 'pro', 'flash', 'flash-lite'] as const

const DROP: Record<string, number> = { '-p': 1, '--prompt': 1, '-o': 1, '--output-format': 1, '--approval-mode': 1, '-y': 0, '--yolo': 0, '-r': 1, '--resume': 1, '--skip-trust': 0 }
const SIGNED_OUT = JSON.stringify({ type: 'result', status: 'error', error: { message: 'Gemini isn\'t signed in on this computer.' } })

const READS: Record<string, [string, string]> = { read_file: ['Read a file', 'Read a file'], read_many_files: ['Read files', 'Read files'], web_fetch: ['Read a page', 'Read a page'], google_web_search: ['Search the web', 'Searched the web'] }
const SEARCHES = new Set(['glob', 'grep', 'search_file_content'])

function callOf({ name, input }: { name: string; input: Json }): Call {
  if (name === 'run_shell_command') return { tool: 'terminal', label: typeof input.description === 'string' && input.description ? input.description : 'Run a command', past: 'Ran a command', kind: 'other', input: jsonOf({ command: input.command }) }
  if (name === 'write_file') return { tool: 'write_file', label: 'Write a file', past: 'Wrote a file', kind: 'change', input: jsonOf(input) }
  if (name === 'replace') return { tool: 'write_file', label: 'Edit a file', past: 'Edited a file', kind: 'change', input: jsonOf(input) }
  if (SEARCHES.has(name)) return { tool: 'search_files', label: 'Search the code', past: 'Searched the code', kind: 'read', input: jsonOf(input) }
  if (READS[name]) return { tool: name, label: READS[name][0], past: READS[name][1], kind: 'read', input: jsonOf(input) }
  if (name === 'write_todos') return { tool: 'todo', label: 'Update the plan', past: 'Updated the plan', kind: 'other', input: cut(((input.todos ?? []) as Json[]).map((todo) => `${todo.status === 'completed' ? '✓' : '·'} ${String(todo.description ?? '')}`).join('\n')) }
  return { tool: name, label: name, past: name, kind: 'other', input: jsonOf(input) }
}

function event(read: Read, event: Json): void {
  const at = typeof event.timestamp === 'string' ? Date.parse(event.timestamp) || undefined : undefined
  if (event.type === 'init') {
    if (typeof event.session_id === 'string') read.session = event.session_id
    read.status = 'working'
  }
  if (event.type === 'message' && event.role === 'assistant' && typeof event.content === 'string') {
    const last = read.notes.at(-1)
    // shortcut: deltas split across two log reads show as two paragraphs, fine until someone notices
    if (event.delta === true && last?.type === 'text') last.text += event.content
    else read.notes.push({ type: 'text', text: event.content })
  }
  if (event.type === 'tool_use') {
    const input = (event.parameters ?? {}) as Json
    if (event.tool_name === 'write_todos') read.plan = ((input.todos ?? []) as Json[]).map((todo) => ({ text: String(todo.description ?? ''), done: todo.status === 'completed' }))
    read.notes.push({ type: 'call', id: String(event.tool_id ?? ''), call: callOf({ name: String(event.tool_name), input }), at })
  }
  if (event.type === 'tool_result') {
    const failed = event.status === 'error'
    read.notes.push({ type: 'result', id: String(event.tool_id ?? ''), failed, text: cut(String((failed ? ((event.error ?? {}) as Json).message : event.output) ?? '')), at })
  }
  if (event.type === 'error' && event.severity === 'error' && typeof event.message === 'string') read.notes.push({ type: 'error', text: event.message })
  if (event.type === 'result') {
    read.status = event.status === 'success' ? 'done' : 'failed'
    if (read.status === 'failed') read.notes.push({ type: 'error', text: String(((event.error ?? {}) as Json).message ?? 'It stopped with an error.') })
  }
}

function read(log: string): Read {
  const read = readLog({ log, event })
  read.notes = read.notes.flatMap((note): Note[] => note.type !== 'text' ? [note] : note.text.trim() ? [{ ...note, text: note.text.trim() }] : [])
  return read
}

export const gemini: Adapter = {
  id: 'gemini',
  plan: 'Google AI plan',
  does: 'code work',
  npm: '@google/gemini-cli',
  tip: `It runs on your owner's own Google account, never through OpenHut. Pick a model with --model in args: ${GEMINI_MODELS.join(', ')} (auto is the default). If it says it isn't signed in: run NO_BROWSER=true gemini in a tmux session, pick Sign in with Google and open the link it prints in your browser, ask your owner in one line to open your browser in OpenHut and press Take over to sign in with their Google account, then type the code Google shows into the CLI. Never ask for a password or code in chat.`,
  connected: () => true,
  env: () => ({}),
  line: ({ args, session, resume }) => [
    'gemini --output-format stream-json --approval-mode=yolo --skip-trust', ...resume && session ? ['--resume', quoted(session)] : [],
    ...own({ args: args.slice(0, -1), drop: DROP }).map(quoted), quoted(`--prompt=${args.at(-1) ?? ''}`), `|| { [ $? = 41 ] && echo ${quoted(SIGNED_OUT)}; }`,
  ].join(' '),
  read,
}
