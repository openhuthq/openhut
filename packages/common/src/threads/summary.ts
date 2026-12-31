import type { ToolCall, Work } from './thread.ts'

const ORDER: Record<ToolCall['kind'], number> = { delete: 0, change: 1, other: 2, read: 3 }
const SHOWN = new Set<ToolCall['status']>(['done', 'running'])

// The bot's own words are the same before and after. A raw shell command isn't: "Run git log", "Ran git log".
export function plainStep(call: ToolCall): ToolCall {
  const command = (call.tool === 'terminal' || call.tool === 'Bash') && call.label !== call.past
  return command ? { ...call, label: 'Run a command', past: 'Ran a command' } : { ...call, label: plain(call.label), past: plain(call.past) }
}

const DOUBLED = /^(?:run|get|set|stop|put|cut)$/i

// What a step says while it runs: "Running a command", then "Ran a command". The bot's own words stay as they are.
// Once done it says what it did, and one that didn't end well keeps what it tried to do.
export function labelOf(call: ToolCall): string {
  const { label, past } = plainStep(call)
  if (call.status !== 'running') return call.status === 'done' ? past : label
  const [verb = '', ...rest] = label.split(' ')
  if (/ing$/i.test(verb) || label === past && verb !== 'Read') return label
  const stem = DOUBLED.test(verb) ? verb + verb.at(-1) : verb.replace(/(?<=[^e])e$/, '')
  return [`${stem}ing`, ...rest].join(' ')
}

export type StepKind = 'code' | 'web' | 'file' | 'memory' | 'connection' | 'find' | 'task' | 'other'

export function kindOf(tool: string): StepKind {
  if (/(^|_)(create|update|list|get)_tasks?$/.test(tool)) return 'task'
  if (/call_tool/.test(tool)) return 'connection'
  if (/code|terminal|process|shell/.test(tool)) return 'code'
  if (/web|browser|url|fetch/.test(tool)) return 'web'
  if (/list_tools|describe_tool|search/.test(tool)) return 'find'
  if (/file|patch|read|write/.test(tool)) return 'file'
  if (/memory|skill|todo|session/.test(tool)) return 'memory'
  return 'other'
}

// The step the live row names: the latest one running, but a read beside real work gives way to it. Between two steps the last one stays.
// After one that failed there is none, and the bot is thinking.
export function liveCall(calls: ToolCall[]): ToolCall | undefined {
  const running = calls.filter(({ status }) => status === 'running')
  const last = calls.at(-1)
  return running.filter(({ kind }) => kind !== 'read').at(-1) ?? running.at(-1) ?? (last?.status === 'done' ? last : undefined)
}

// A command keeps the words it was given: "Run the tests". Beside "Wrote a file" those would mix two tenses in one line.
const described = (call: ToolCall) => call.tool === 'terminal' && call.label === call.past

const plain = (text: string) => text.replace(/([^.])\.$/, '$1')

export function summaryOf(work: Work, room = Infinity): string {
  const groups = new Map<string, ToolCall[]>()
  const shown = work.calls.filter((each) => SHOWN.has(each.status))
  const mixed = shown.some(described) && shown.some(({ label, past }) => label !== past)
  for (const each of shown) {
    const call = mixed && described(each) ? { ...each, past: 'Ran a command' } : each
    groups.set(call.past, [...groups.get(call.past) ?? [], call])
  }
  // A newer server can send the phone a kind this build doesn't know.
  const rank = ([call]: ToolCall[]) => ORDER[call.kind] ?? ORDER.other
  const ordered = [...groups.values()].sort((a, b) => rank(a) - rank(b))
  if (!ordered.length) return work.calls[0] ? `Tried to ${lower(work.calls[0].label)}` : ''
  const clauses = ordered.slice(0, 2).map((group, index) => {
    const past = plain(group[0].past)
    const clause = group.length > 1 ? `${past} ${times(group.length)}` : past
    return index ? lower(clause) : clause
  })
  const after = (shown: number) => ordered.slice(shown).reduce((sum, group) => sum + group.length, 0)
  const line = after(2) ? `${clauses.join(', ')} and ${after(2)} more` : clauses.join(' and ')
  return clauses.length > 1 && line.length > room ? `${clauses[0]} and ${after(1)} more` : line
}

// A step that failed and was followed by one that worked is how bots find their way, not trouble for the reader.
export function troubleOf(work: Work) {
  const last = work.calls.slice(work.calls.map((call) => call.status).lastIndexOf('done') + 1)
  return { failed: last.filter((call) => call.status === 'failed').length, blocked: work.calls.filter((call) => call.status === 'blocked').length }
}

// A command that answered no, like a check for a missing tool, isn't red either. Red is for a step that says what went wrong.
export const triedOnly = ({ status, error }: ToolCall) => status === 'failed' && !error

// Steps that failed or were blocked, for the line that sums them up.
export function troubleLine(calls: ToolCall[]): string {
  const { failed, blocked } = troubleOf({ calls: calls.filter((call) => !triedOnly(call)), ms: 0 })
  return [failed && `${failed} failed`, blocked && `${blocked} blocked`].filter(Boolean).join(' · ')
}

// Some models open each stretch of thinking with a bold or # title. For the rest it's the last whole sentence, never a half-written one.
export function headingOf(thought = ''): string | undefined {
  const [, bold, title] = [...thought.matchAll(/^\s*(?:\*\*([^*\n]+)\*\*|#{1,6} +(\S.*?))\s*$/gm)].at(-1) ?? []
  const whole = thought.match(/[^\n]{12,}?(?:[.!?](?=\s)|(?=\n))/g)?.at(-1)
  return (bold ?? title ?? whole)?.replace(/[*`]/g, '').replace(/[.…:\s]+$/, '').trim().slice(0, 120) || undefined
}

export function durationOf(ms: number): string {
  const seconds = Math.round(ms / 1000)
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`
}

function times(count: number) {
  return count === 2 ? 'twice' : `${count} times`
}

function lower(text: string) {
  return text.charAt(0).toLowerCase() + text.slice(1)
}

export function elapsed(seconds: number): string {
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}
