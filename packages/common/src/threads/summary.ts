import { BOT_HOME } from './home.ts'
import { plainLine } from './reply.ts'
import { isCoder } from '../bots/coder.ts'
import type { StepUse, ToolCall, Work } from './thread.ts'

// The bot's own words are the same before and after. A raw shell command isn't, so it goes by its program: "Run git", "Ran git".
export function plainStep(call: ToolCall): ToolCall {
  const command = (call.tool === 'terminal' || call.tool === 'Bash') && call.label !== call.past
  if (!command) return { ...call, label: plain(call.label), past: plain(call.past) }
  const program = programOf(call.input) ?? 'a command'
  return { ...call, label: `Run ${program}`, past: `Ran ${program}` }
}

// What a shell was asked to run, without the shell itself: Codex sends `/bin/bash -lc "git status"`, and mixes both quotes in one command.
export function commandOf(raw: string): string {
  const script = SHELL.exec(raw.trim())?.[1]
  if (script === undefined) return raw.trim()
  if (!/^['"]/.test(script)) return script.trim()
  return script.replace(QUOTED, (_, single?: string, double?: string, bare?: string) => single ?? double?.replace(/\\(["\\$`\n])/g, '$1') ?? bare ?? '').trim()
}

const ESCAPED: Record<string, string> = { n: '\n', t: '\t', r: '\r', b: '', f: '' }
const unescaped = (text?: string) => text?.replace(/\\(?:u([0-9a-f]{4})|(.))/gi, (_, code?: string, char = '') => code ? String.fromCharCode(parseInt(code, 16)) : ESCAPED[char] ?? char)

const COMMAND = /"command":\s*"((?:[^"\\]|\\.)*)/
const SHELL = /^(?:\S*\/)?(?:ba|z)?sh -l?c ([^]+)$/
const QUOTED = /'([^']*)(?:'|$)|"((?:[^"\\]|\\[^])*)(?:"|\\?$)|\\([^])/g
const BEFORE = /^(?:\s*(?:(?:cd|export|set|source)\s[^;&|\n]*(?:&&|;|\n)|\w+=(?:"[^"]*"|'[^']*'|[^\s;&|]*)[\s;]|sudo\s|env\s))*\s*/
const WORDS_OF_SHELL = new Set(['for', 'if', 'while', 'until', 'case', 'function', 'do', 'test'])

const commandIn = (input = '') => commandOf(unescaped(COMMAND.exec(input)?.[1]) ?? (input.startsWith('{') ? '' : input))

// What a command runs, without the folder it goes to first and the variables it sets. None when that isn't plain.
function programOf(input = ''): string | undefined {
  const program = /^[^\s;&|<>()]+/.exec(commandIn(input).replace(BEFORE, ''))?.[0].split('/').at(-1) ?? ''
  return /^[a-z][\w.+-]{0,23}$/i.test(program) && !WORDS_OF_SHELL.has(program) ? program : undefined
}

const DOUBLED = /^(?:run|get|set|stop|put|cut)$/i

// What a step says while it runs: "Running a command", then "Ran a command". The bot's own words stay as they are.
// Once done it says what it did, and one that didn't end well keeps what it tried to do.
export function labelOf(call: ToolCall): string {
  const { label, past } = plainStep(call)
  if (call.status === 'running') return nowDoing({ label, past })
  return call.status === 'done' ? past : label
}

export function nowDoing({ label, past = label }: { label: string; past?: string }): string {
  const [verb = '', ...rest] = label.split(' ')
  // "Read" is the same before and after, so only it has to change. "Read the code and run the tests" has a second verb, so it stays.
  if (/ing$/i.test(verb) || label === past && (verb !== 'Read' || /,| and /.test(label))) return label
  const stem = DOUBLED.test(verb) ? verb + verb.at(-1) : verb.replace(/(?<=[^e])e$/, '')
  return [`${stem}ing`, ...rest].join(' ')
}

export type StepKind = 'code' | 'web' | 'read' | 'edit' | 'memory' | 'connection' | 'find' | 'task' | 'other'

// What gives a step its icon, out of what says it. An older server names the coder as the tool.
export function usedBy(said: unknown): StepUse | undefined {
  const { tool, connectionId, coder: named } = (said ?? {}) as Record<string, unknown>
  const coder = [named, tool].find(isCoder)
  const use = { ...typeof tool === 'string' && { tool }, ...typeof connectionId === 'string' && { connectionId }, ...coder && { coder } }
  return Object.keys(use).length ? use : undefined
}

export function kindOf(tool: string): StepKind {
  if (/(^|_)(create|update|list|get)_tasks?$|^todo/i.test(tool)) return 'task'
  if (/call_tool/.test(tool)) return 'connection'
  if (/code|terminal|process|shell/.test(tool)) return 'code'
  if (/web|browser|url|fetch/.test(tool)) return 'web'
  if (/list_tools|describe_tool|search/.test(tool)) return 'find'
  if (/read/.test(tool)) return 'read'
  if (/^(?:write_file|patch|edit|multiedit|write)$/i.test(tool)) return 'edit'
  if (/memory|skill|session/.test(tool)) return 'memory'
  return 'other'
}

// The step the live row names: the latest one running, but a read beside real work gives way to it. Between two steps the last one stays,
// still in the present tense, as in T3 Code. After one that failed there is none, and the bot is thinking.
export function liveCall(calls: ToolCall[]): ToolCall | undefined {
  const running = calls.filter(({ status }) => status === 'running')
  const last = calls.at(-1)
  return running.filter(({ kind }) => kind !== 'read').at(-1) ?? running.at(-1) ?? (last?.status === 'done' ? { ...last, status: 'running' } : undefined)
}

const plain = (text: string) => text.replace(/([^.])\.$/, '$1')

// What steps next to each other did, in T3 Code's words: "Used GitHub, ran 3 commands, and changed 2 files". The apps come first, then the
// two that matter most, in the order they happened, and the rest is counted. A step on its own keeps its own words.
export function summaryOf({ calls }: Pick<Work, 'calls'>): string {
  const { only, apps, own, named } = partsOf(calls)
  if (only) return didOf({ action: '', calls: [only] })
  if (!own.length && !apps.length) return calls[0] ? `Tried to ${lower(calls[0].label)}` : ''
  const others = own.length - named.reduce((sum, { count }) => sum + count, 0)
  return joined([...apps.length ? [`Used ${joined(apps)}`] : [], ...named.map(({ text }, at) => at || apps.length ? lower(text) : text), ...others ? [`performed ${counted({ count: others, thing: 'other action' })}`] : []])
}

// The step those words name first, which gives them their icon.
export function leadOf(calls: ToolCall[]): ToolCall | undefined {
  const { only, inApps, named } = partsOf(calls)
  return only ?? inApps[0] ?? named[0]?.first ?? calls[0]
}

function partsOf(calls: ToolCall[]) {
  const ran = calls.filter(({ status }) => status !== 'asked' && status !== 'blocked')
  const made = ran.some(({ tool }) => tool !== 'todo') ? ran.filter(({ tool }) => tool !== 'todo') : ran
  const inApps = made.filter(({ app, connectionId, kind, label, past }) => (kind !== 'delete' || label === past) && !!(app || connectionId))
  const own = made.filter((call) => !inApps.includes(call))
  const groups = new Map<string, ToolCall[]>()
  for (const call of own) groups.set(actionOf(call), [...groups.get(actionOf(call)) ?? [], call])
  const clauses = [...groups].map(([action, all], at) => ({ at, count: all.length, first: all[0], rank: rankOf({ action, calls: all }), text: didOf({ action, calls: all }) }))
  const named = [...clauses].sort((a, b) => a.rank - b.rank || a.at - b.at).slice(0, 2).sort((a, b) => a.at - b.at)
  return { only: made.length === 1 ? made[0] : undefined, inApps, apps: [...new Set(inApps.map(({ app }) => app ?? 'an app'))], own, named }
}

const FILES = /"(?:file_path|absolute_path|path|files)":\s*"((?:[^"\\]|\\.)*)"/

function actionOf({ tool, label, past, kind }: ToolCall): string {
  if (kind === 'delete' && label !== past) return past
  if (tool === 'terminal' || tool === 'Bash') return 'command'
  if (tool === 'codemode') return 'script'
  if (tool === 'read_file' || kindOf(tool) === 'edit') return tool === 'read_file' ? tool : 'edit'
  // The bot's own words say what to do, not what was done.
  return label === past && !past.startsWith('Read ') ? 'tool' : past
}

function rankOf({ action, calls: [first] }: { action: string; calls: ToolCall[] }): number {
  if (['command', 'script', 'edit'].includes(action) || first?.kind === 'delete' || first?.kind === 'change') return 0
  return first?.kind === 'read' ? 1 : 2
}

function didOf({ action, calls }: { action: string; calls: ToolCall[] }): string {
  const count = calls.length
  if (action === 'command' || action === 'script') return `Ran ${counted({ count, thing: action })}`
  if (action === 'tool') return `Used ${counted({ count, thing: action })}`
  if (action === 'edit' || action === 'read_file') return `${action === 'edit' ? 'Changed' : 'Read'} ${counted({ count: filesIn(calls), thing: 'file' })}`
  const went = calls.filter(({ status }) => status === 'done' || status === 'running')
  const [first = calls[0]!] = went
  if (!went.length) return `Tried to ${lower(plain(first.label))}`
  const { past } = plainStep(first)
  return went.length > 1 ? `${past} ${went.length} times` : past
}

function filesIn(calls: ToolCall[]): number {
  const named = calls.map(({ input = '' }) => FILES.exec(input)?.[1]?.split(', ') ?? [])
  return new Set(named.flat()).size + named.filter((files) => !files.length).length
}

const counted = ({ count, thing }: { count: number; thing: string }) => `${count} ${thing}${count === 1 ? '' : 's'}`

const joined = (clauses: string[]): string => clauses.length < 3 ? clauses.join(' and ') : `${clauses.slice(0, -1).join(', ')}, and ${clauses.at(-1)}`

// A step that failed and was followed by one that worked is how bots find their way, not trouble for the reader.
export function troubleOf(work: Work) {
  const last = work.calls.slice(work.calls.map((call) => call.status).lastIndexOf('done') + 1)
  return { failed: last.filter((call) => call.status === 'failed').length, blocked: work.calls.filter((call) => call.status === 'blocked').length }
}

// A command that answered no, like a check for a missing tool, isn't red either. Red is for a step that says what went wrong.
export const triedOnly = ({ status, error }: ToolCall) => status === 'failed' && !error

// Some models open each stretch of thinking with a bold or # title. For the rest it's the first sentence, as it is written, so the line stays
// put once it is there. Both as in T3 Code. One still being written (`live`) has none until that much of it is there.
export function headingOf(thought = '', live = false): string | undefined {
  const [, bold, title] = [...thought.matchAll(/^\s*(?:\*\*([^*\n]+)\*\*|#{1,6} +(\S.*?))\s*$/gm)].at(-1) ?? []
  const text = plainLine(bold ?? title ?? thought)
  const end = !bold && !title && /[.?!]["'”’)]?(?=\s)|[。！？]["'”’）」』]?/.exec(text)
  if (live && !bold && !title && !end) return undefined
  return (end ? text.slice(0, end.index + end[0].length) : text) || undefined
}

// A GitHub call starts with its owner, the same on every step: its file, number or repository says which one this is.
function repoHint(input: string) {
  if (!/^\s*\{\s*"owner":/.test(input)) return undefined
  const number = /"(?:pullNumber|pull_number|issue_number)":\s*(\d+)/.exec(input)?.[1]
  return /"path":\s*"([^"]+)"/.exec(input)?.[1] ?? (number && `#${number}`) ?? /"repo":\s*"([^"]+)"/.exec(input)?.[1]
}

export function hintOf(input: string) {
  if (input.trim() === '{}') return undefined
  const repo = repoHint(input)
  if (repo) return repo
  const value = unescaped(/^\s*\{\s*"[^"]+":\s*"((?:[^"\\]|\\.)*)/.exec(input)?.[1])
  if (value === undefined && /^\s*[{[]/.test(input)) return undefined
  return firstLine(value ?? input)
}

const firstLine = (text: string) => text.split('\n').find((line) => line.trim())?.trim()

const RAN: Partial<Record<ToolCall['status'], string>> = { running: 'Running', blocked: 'Run', asked: 'Run' }
const THE_FILE = / (?:a file|files)$/

// The line of a step: its words, and next to them the command, file or search it is about. A raw command and a file are named only there, as in
// T3 Code: "Ran  git status", "Edited  src/login.js". A command the bot described needs no more than that.
export function stepLine(call: ToolCall): { label: string; hint?: string } {
  const { label, command, files, hint } = aboutOf(call)
  if (command) return { label: RAN[call.status] ?? 'Ran', hint: command }
  const [file, ...more] = files ?? []
  return file === undefined ? { label, ...hint && { hint } } : { label, hint: more.length ? `${file} +${more.length} more` : file }
}

// The same for a step that isn't opened from a line of steps: "Ran git", "Edited login.js". The command and the whole path are inside.
export function shortLine(call: ToolCall): { label: string; hint?: string } {
  const { label, command, files, hint } = aboutOf(call)
  if (command) return { label: labelOf(call) }
  const [file, ...more] = files ?? []
  if (file !== undefined) return { label: `${label} ${file.split('/').at(-1)}${more.length ? ` and ${more.length} more` : ''}` }
  return { label, ...kindOf(call.tool) === 'web' && hint && { hint } }
}

function aboutOf(call: ToolCall): { label: string; command?: string; files?: string[]; hint?: string } {
  const { tool, input = '' } = call
  const label = labelOf(call)
  if (tool === 'codemode' || tool === 'todo' || call.label === call.past && kindOf(tool) === 'code') return { label }
  const command = (tool === 'terminal' || tool === 'Bash') && firstLine(commandIn(input))
  if (command) return { label, command }
  const hint = hintOf(input)?.replaceAll(`${BOT_HOME}/`, '')
  if (!hint || label.includes(hint)) return { label }
  return THE_FILE.test(label) ? { label: label.replace(THE_FILE, ''), files: hint.split(', ') } : { label, hint }
}

export function durationOf(ms: number): string {
  const seconds = Math.round(ms / 1000)
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`
}

// "CI passed" keeps its capitals.
function lower(text: string) {
  return /^[A-Z]{2}/.test(text) ? text : text.charAt(0).toLowerCase() + text.slice(1)
}

const LATE_SECONDS = 2
export const secondsIn = (ms: number): number => Math.max(0, Math.floor(ms / 1000))
export const tookSeconds = (ms: number): number => Math.max(1, Math.round(ms / 1000))
// A finished reply takes a moment to get here, and its clock runs on until then. The number someone saw last (`seen`) doesn't go back for that.
export function endSeconds({ ms, seen }: { ms: number; seen: number }): number {
  const took = tookSeconds(ms)
  return seen - took <= LATE_SECONDS ? Math.max(took, seen) : took
}
// How long until a clock that started then shows its next second.
export const nextSecond = (from: number): number => 1000 - ((Date.now() - from) % 1000 + 1000) % 1000

// A head has little room: "3m", "1h 12m".
export const elapsedShort = (seconds: number): string => seconds < 60 || seconds >= 3600 ? elapsed(seconds) : `${Math.floor(seconds / 60)}m`

export function elapsed(seconds: number): string {
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}
