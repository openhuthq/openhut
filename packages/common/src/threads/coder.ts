import * as z from 'zod/mini'

export const CoderRun = z.object({
  id: z.string(),
  coder: z.enum(['claude', 'codex']),
  title: z.string(),
  status: z.enum(['working', 'paused', 'done', 'failed']),
  plan: z.array(z.object({ text: z.string(), state: z.enum(['done', 'doing', 'todo']) })),
  steps: z.array(z.object({ text: z.string(), done: z.boolean() })),
  text: z.string(),
  files: z.array(z.object({ path: z.string(), added: z.number(), removed: z.number() })),
  ms: z.number(),
  session: z.optional(z.string()),
  made: z.optional(z.array(z.object({ id: z.string(), title: z.string(), kind: z.string(), access: z.string(), size: z.number() }))),
})
export type CoderRun = z.infer<typeof CoderRun>

type Run = Omit<CoderRun, 'id' | 'title' | 'ms' | 'made'>
type Json = Record<string, unknown>

const CODERS = { claude: 'Claude Code', codex: 'Codex' } as const
export const coderName = (coder: CoderRun['coder']): string => CODERS[coder]

export type CoderState = Run

export function runOf({ coder, log, from }: { coder: CoderRun['coder']; log: string; from?: Run }): Run {
  const run: Run = from ? structuredClone(from) : { coder, status: 'working', plan: [], steps: [], text: '', files: [] }
  for (const line of log.split('\n')) {
    const event = parse(line)
    if (event) (coder === 'claude' ? claudeEvent : codexEvent)(run, event)
  }
  return run
}

function parse(line: string): Json | undefined {
  if (!line.startsWith('{')) return undefined
  try { return JSON.parse(line) as Json } catch { return undefined }
}

const lines = (text: unknown): number => typeof text === 'string' && text ? text.split('\n').length : 0
const short = (path: string): string => path.split('/').slice(-2).join('/')

function touch(run: Run, { path, added, removed }: { path: string; added: number; removed: number }): void {
  const file = run.files.find((each) => each.path === path)
  if (file) { file.added += added; file.removed += removed } else run.files.push({ path, added, removed })
}

function finish(run: Run): void {
  for (const step of run.steps) step.done = true
}

function claudeEvent(run: Run, event: Json): void {
  if (typeof event.session_id === 'string') run.session = event.session_id
  if (event.type === 'result') {
    finish(run)
    run.status = event.is_error === true || event.subtype !== 'success' ? 'failed' : 'done'
    if (typeof event.result === 'string' && event.result) run.text = event.result
    return
  }
  if (event.type !== 'assistant') return
  const content = ((event.message as Json | undefined)?.content ?? []) as Json[]
  for (const block of content) {
    if (block.type === 'text' && typeof block.text === 'string' && block.text.trim()) run.text = block.text.trim()
    if (block.type !== 'tool_use') continue
    finish(run)
    const input = (block.input ?? {}) as Json
    const path = typeof input.file_path === 'string' ? input.file_path : ''
    if (block.name === 'TodoWrite') {
      run.plan = ((input.todos ?? []) as Json[]).map((todo) => ({ text: String(todo.content ?? ''), state: todo.status === 'completed' ? 'done' : todo.status === 'in_progress' ? 'doing' : 'todo' }))
      continue
    }
    if (block.name === 'Edit') touch(run, { path, added: lines(input.new_string), removed: lines(input.old_string) })
    if (block.name === 'MultiEdit') for (const edit of (input.edits ?? []) as Json[]) touch(run, { path, added: lines(edit.new_string), removed: lines(edit.old_string) })
    if (block.name === 'Write') touch(run, { path, added: lines(input.content), removed: 0 })
    run.steps.push({ text: claudeStep(String(block.name), input, path), done: false })
  }
}

function claudeStep(name: string, input: Json, path: string): string {
  if (name === 'Read') return `Read ${short(path)}`
  if (name === 'Edit' || name === 'MultiEdit') return `Edited ${short(path)}`
  if (name === 'Write') return `Wrote ${short(path)}`
  if (name === 'Bash') return typeof input.description === 'string' ? input.description : `Ran ${String(input.command ?? '').slice(0, 60)}`
  if (name === 'Grep' || name === 'Glob') return `Searched for ${String(input.pattern ?? '')}`
  if (name === 'WebFetch' || name === 'WebSearch') return 'Looked on the web'
  if (name === 'Task') return typeof input.description === 'string' ? input.description : 'Handed off a task'
  return name
}

function codexEvent(run: Run, event: Json): void {
  if (event.type === 'thread.started' && typeof event.thread_id === 'string') run.session = event.thread_id
  if (event.type === 'turn.completed') { finish(run); run.status = 'done' }
  if (event.type === 'turn.failed' || event.type === 'error') { finish(run); run.status = 'failed' }
  const item = event.item as Json | undefined
  if (!item || !String(event.type).startsWith('item.')) return
  const done = event.type === 'item.completed'
  if (item.type === 'agent_message' && typeof item.text === 'string') run.text = item.text.trim()
  if (item.type === 'todo_list') {
    const items = (item.items ?? []) as Json[]
    const next = items.findIndex((each) => each.completed !== true)
    run.plan = items.map((each, at) => ({ text: String(each.text ?? ''), state: each.completed === true ? 'done' : at === next ? 'doing' : 'todo' }))
  }
  const text = codexStep(item)
  if (!text) return
  const step = run.steps.find((each) => each.text === text && !each.done)
  if (step) step.done = done
  else if (event.type !== 'item.updated') run.steps.push({ text, done })
  if (item.type === 'file_change' && done) for (const change of (item.changes ?? []) as Json[]) touch(run, { path: String(change.path ?? ''), added: 0, removed: 0 })
}

function codexStep(item: Json): string | undefined {
  if (item.type === 'command_execution') return `Ran ${String(item.command ?? '').replace(/^bash -lc /, '').slice(0, 60)}`
  if (item.type === 'file_change') return `Edited ${((item.changes ?? []) as Json[]).map((change) => short(String(change.path ?? ''))).join(', ')}`
  if (item.type === 'mcp_tool_call') return `Used ${String(item.tool ?? 'a tool')}`
  if (item.type === 'web_search') return 'Looked on the web'
  return undefined
}
