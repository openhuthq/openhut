import { isCoder, type Coder } from '@openhut/common/bots/coder.ts'
import type { StepUse, ToolCall, ToolProgress, Work } from '@openhut/common/threads/thread.ts'
import { connectionService, type BotTool, type ConnectionCall } from '../../plugins/connections/connection-service.ts'
import type { ToolSpec } from '../integrations/connector.ts'
import { permissions } from '../permissions/permissions.ts'
import { redactValues } from '../../plugins/connections/redact.ts'
import { GENERIC, ownTools } from '../../core/skills.ts'

const MAX_OPEN = 50
const watching = new Map<string, (work: Work) => void>()

export const workFeed = {
  watch({ threadId, botId, on }: { threadId: string; botId: string; on: (work: Work) => void }): () => void {
    const key = `${threadId}:${botId}`
    watching.set(key, on)
    return () => { if (watching.get(key) === on) watching.delete(key) }
  },
  show: ({ threadId, botId, work }: { threadId: string; botId: string; work: Work }): void => watching.get(`${threadId}:${botId}`)?.(work),
}
const MAX_INPUT = 1000
const MAX_OUTPUT = 2000
const MAX_SAID = 120
export const BOOKKEEPING = 'update_thread'
export const HIDDEN = new Set(['list_tools', 'describe_tool', 'read_skill', 'get_self', BOOKKEEPING])
const ASKS = new Set(['channel', 'connect', 'send_card'])
type Kind = ToolCall['kind']
const BUILT_IN: Record<string, [string, string, Kind]> = {
  web_search: ['Search the web', 'Searched the web', 'read'],
  web_extract: ['Read a web page', 'Read a web page', 'read'],
  terminal: ['Run a command', 'Ran a command', 'other'],
  process: ['Check a command', 'Checked a command', 'other'],
  execute_code: ['Run code', 'Ran code', 'other'],
  codemode: ['Run a script', 'Ran a script', 'other'],
  read_file: ['Read a file', 'Read a file', 'read'],
  search_files: ['Search files', 'Searched files', 'read'],
  write_file: ['Write a file', 'Wrote a file', 'change'],
  patch: ['Edit a file', 'Edited a file', 'change'],
  vision_analyze: ['Look at an image', 'Looked at an image', 'read'],
  image_generate: ['Make an image', 'Made an image', 'change'],
  recall: ['Search Memory', 'Searched Memory', 'read'],
  remember: ['Update Memory', 'Updated Memory', 'change'],
  skills_list: ['List skills', 'Listed skills', 'read'],
  skill_view: ['Read a skill', 'Read a skill', 'read'],
  skill_manage: ['Update a skill', 'Updated a skill', 'change'],
  todo: ['Update its plan', 'Updated its plan', 'other'],
  delegate_task: ['Hand off a task', 'Handed off a task', 'other'],
  send_message: ['Send a message', 'Sent a message', 'change'],
  connect: ['Ask for access', 'Asked for access', 'other'],
  self: ['Check its settings', 'Checked its settings', 'read'],
  channel: ['Ask about a channel', 'Asked about a channel', 'change'],
  webhook: ['Set up a webhook', 'Set up a webhook', 'other'],
  send_card: ['Ask a question', 'Asked a question', 'other'],
  routine: ['Handle a follow-up', 'Handled a follow-up', 'other'],
  delegate: ['Hand off work', 'Handed off work', 'other'],
  list_work: ['Check the team\'s work', 'Checked the team\'s work', 'read'],
  Bash: ['Run a command', 'Ran a command', 'other'],
  Read: ['Read a file', 'Read a file', 'read'],
  Edit: ['Edit a file', 'Edited a file', 'change'],
  MultiEdit: ['Edit a file', 'Edited a file', 'change'],
  Write: ['Write a file', 'Wrote a file', 'change'],
  Grep: ['Search files', 'Searched files', 'read'],
  Glob: ['Find files', 'Found files', 'read'],
  WebFetch: ['Read a web page', 'Read a web page', 'read'],
  WebSearch: ['Search the web', 'Searched the web', 'read'],
  Task: ['Hand off a task', 'Handed off a task', 'other'],
  TodoWrite: ['Update its plan', 'Updated its plan', 'other'],
}
const QUIET = new Set(['list_work'])
const VERBS: Record<string, string> = {
  query: 'Queried', ask: 'Asked', list: 'Listed', get: 'Read', read: 'Read', search: 'Searched', find: 'Found', fetch: 'Fetched', check: 'Checked', describe: 'Described',
  create: 'Created', add: 'Added', update: 'Updated', edit: 'Edited', set: 'Set', write: 'Wrote', save: 'Saved', comment: 'Commented on', reply: 'Replied to',
  delete: 'Deleted', remove: 'Removed', cancel: 'Canceled', close: 'Closed', archive: 'Archived', merge: 'Merged', move: 'Moved', copy: 'Copied', assign: 'Assigned',
  run: 'Ran', execute: 'Ran', send: 'Sent', post: 'Posted', open: 'Opened', start: 'Started', stop: 'Stopped', restart: 'Restarted', deploy: 'Deployed', publish: 'Published',
  push: 'Pushed', upload: 'Uploaded', download: 'Downloaded', export: 'Exported', import: 'Imported', draw: 'Drew', generate: 'Generated', analyze: 'Analyzed',
  resize: 'Resized', manage: 'Managed', wait: 'Waited for', invoke: 'Used', call: 'Used', use: 'Used',
}
const PRESENT: Record<string, string> = { invoke: 'use', call: 'use', execute: 'run', get: 'read', comment: 'comment on', reply: 'reply to', wait: 'wait for' }
const FILLER = new Set(['mcp', 'tool', 'openhut', 'gateway'])

export function labelOf({ name, app, title }: { name: string; app?: string | null; title?: string }): { label: string; past: string } {
  const source = title?.trim() || name
  const words = source.replace(/([a-z])([A-Z])/g, '$1 $2').split(/[\s_.-]+/).filter((word) => word && !FILLER.has(word.toLowerCase()) && word.toLowerCase() !== app?.toLowerCase()).map((word) => /^[A-Z][a-z]+$/.test(word) || /^[A-Z0-9_]+$/.test(source) ? word.toLowerCase() : word)
  const at = words.findIndex((word) => Object.hasOwn(VERBS, word.toLowerCase()))
  const object = words.filter((_, index) => index !== at).join(' ')
  const where = app ? (object ? ` in ${app}` : ` ${app}`) : ''
  if (at < 0) return { label: `Use ${[app, object].filter(Boolean).join(' ')}`, past: `Used ${[app, object].filter(Boolean).join(' ')}` }
  const verb = words[at].toLowerCase()
  const present = PRESENT[verb] ?? verb
  return { label: capital(`${present}${object ? ` ${object}` : ''}${where}`), past: `${VERBS[verb]}${object ? ` ${object}` : ''}${where}` }
}

export function kindOf(spec: ToolSpec): Kind {
  const group = permissions.groupOf(spec)
  if (group === 'create' || group === 'update') return 'change'
  return group
}

export function builtIn({ name, input }: { name: string; input?: string }): Omit<ToolCall, 'id' | 'status' | 'ms'> {
  const known = BUILT_IN[name] ?? (name.startsWith('browser_') ? ['Use the browser', 'Used the browser', 'other'] as const : undefined)
  const [label, past, kind] = known ?? [labelOf({ name }).label, labelOf({ name }).past, 'other' as const]
  return { tool: name, app: null, kind, label, past, ...input && input !== name && { input: clip(input, MAX_INPUT) } }
}

export function connectionCall(call: ConnectionCall): Omit<ToolCall, 'id'> {
  const spec = call.action?.spec ?? call.spec
  const status = ({ allowed: 'done', asked: 'asked', denied: 'blocked', failed: 'failed' } as const)[call.outcome]
  const input = Object.keys(call.args).length ? clip(JSON.stringify(redactValues(call.args), null, 2), MAX_INPUT) : undefined
  return {
    tool: spec?.name ?? call.name, app: call.app, ...call.connectionId && { connectionId: call.connectionId },
    kind: spec ? kindOf(spec) : 'other', ...labelOf({ name: spec?.name ?? call.name, app: call.app, title: call.action?.label ?? spec?.annotations?.title }),
    ...input && { input }, ...call.output && { output: clip(call.output, MAX_OUTPUT) }, ...call.error && { error: clip(call.error, MAX_OUTPUT) },
    ...said(call.reason), ms: call.ms, status,
  }
}

// A call_tool step is named after the app it used.
export function appStep({ name, tools }: { name: string; tools: BotTool[] }): Omit<ToolCall, 'id' | 'status' | 'ms'> {
  const found = tools.find((each) => each.name === name)
  if (!found) return builtIn({ name })
  const { spec, connection } = found
  return { tool: spec.name, app: connection.name, connectionId: connection.id, kind: kindOf(spec), ...labelOf({ name: spec.name, app: connection.name, title: spec.annotations?.title }) }
}

export function joinCalls({ chips, records }: { chips: Chip[]; records: ConnectionCall[] }): ToolCall[] {
  // A record keeps its id when another is claimed or dropped.
  const made = new Map<number, number>()
  const free = records.map((record) => {
    const nth = made.get(record.at) ?? 0
    made.set(record.at, nth + 1)
    return { record, id: `call${record.at}-${nth}` }
  })
  const calls = chips.map(({ app, name, call, start }): Pick<Chip, 'start' | 'call'> => {
    const index = app ? free.findIndex(({ record }) => record.name === name) : -1
    if (index < 0) return { start, call }
    const [{ record }] = free.splice(index, 1)
    return { start, call: { ...connectionCall(record), id: call.id } }
  })
  const inScripts = free.map(({ record, id }) => ({ start: record.at, call: { ...connectionCall(record), id } }))
  return [...calls, ...inScripts].sort((a, b) => a.start - b.start)
    .map(({ start, call: { input, output, ...call } }, index, { length }) => ({ ...call, at: start, ...index >= length - MAX_OPEN && { ...input && { input }, ...output && { output } } }))
}

export function turnWork({ bot, session, started }: { bot: { id: string; owner_id: string }; session: string; started: number }) {
  const chips: Chip[] = []
  let tools: Promise<BotTool[]> | undefined
  const view = ({ error, cut = 'failed' }: { error?: string; cut?: 'failed' | 'stopped' } = {}): Work => {
    const calls = joinCalls({ chips, records: connectionService.callsSince({ botId: bot.id, session, since: started }) })
    const settled = error === undefined ? calls : calls.map((call) => call.status === 'running' ? { ...call, status: cut } : call)
    return { calls: settled, ms: Date.now() - started, ...error !== undefined && { error } }
  }
  const appTools = () => tools ??= connectionService.tools({ bot }).catch(() => [])
  return {
    // What the icon of a step that is being written is made of, the same as when it runs.
    async use({ tool, label, coder }: { tool?: string; label?: string; coder?: Coder }): Promise<StepUse> {
      if (coder) return { tool: coder, coder }
      if (tool !== 'call_tool' || !label) return tool ? { tool } : {}
      if (ownTools().has(label) || GENERIC.has(label)) return { tool: label }
      const { tool: used, connectionId } = appStep({ name: label, tools: await appTools() })
      return { tool: used, ...connectionId && { connectionId } }
    },

    async tool(progress: ToolProgress): Promise<Work | undefined> {
      const tool = progress.tool ?? progress.name
      const named = tool?.split('__').at(-1)
      const label = progress.label?.trim()
      const own = named === 'call_tool' && label && ownTools().has(label)
      const short = own ? label : named
      if (!short || HIDDEN.has(short)) return undefined
      const id = typeof progress.toolCallId === 'string' ? progress.toolCallId : `t${chips.length}`
      const known = chips.find((chip) => chip.call.id === id)
      if (short === 'call_tool' && !label && !known) return undefined
      const status = endOf({ status: progress.status, tool: short })
      const ownWords = said(typeof progress.description === 'string' ? progress.description : undefined)
      if (known) {
        if (status !== 'running') known.call = { ...known.call, ...ownWords, ...typeof progress.error === 'string' && { error: progress.error }, status, ms: Date.now() - known.start }
        return view()
      }
      if (short === 'call_tool' && label) {
        chips.push({ start: Date.now(), name: label, app: true, call: { ...appStep({ name: label, tools: await appTools() }), ...ownWords, id, ms: 0, status } })
      } else chips.push({ start: Date.now(), name: short, app: false, call: { ...builtIn({ name: short, input: short === 'send_card' || own || QUIET.has(short) ? undefined : label }), ...QUIET.has(short) ? {} : ownWords, ...isCoder(progress.coder) && { coder: progress.coder }, id, ms: 0, status } })
      return view()
    },

    done({ error, stopped }: { error?: string; stopped?: boolean }): Work | undefined {
      const work = view({ error, cut: stopped ? 'stopped' : 'failed' })
      return work.calls.length ? work : undefined
    },
  }
}

function endOf({ status, tool }: { status: unknown; tool: string }): ToolCall['status'] {
  if (status === 'failed' || status === 'asked') return status
  if (status !== 'completed') return 'running'
  return ASKS.has(tool) ? 'asked' : 'done'
}

// The bot's own one-line description of a call (call_tool's description, Claude Code's Bash and Task) beats the fixed label.
function said(text: string | undefined): { label: string; past: string } | Record<string, never> {
  const line = text?.trim().split('\n')[0]
  return line && line.length >= 3 ? { label: clip(line, MAX_SAID), past: clip(line, MAX_SAID) } : {}
}

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text
}

function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

type Chip = { start: number; name: string; app: boolean; call: ToolCall }
