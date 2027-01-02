import type { StartedRun } from './delegation.ts'
import { needsLook, type RunState } from './activity.ts'
import type { Place, Step } from './reply.ts'
import { labelOf, leadOf, liveCall, shortLine, summaryOf } from './summary.ts'
import type { StepUse, ToolCall } from './thread.ts'

type ListRun = { id: string; going: boolean; state: RunState }
type Word = { key: string; live: true; word: string } & StepUse
// A delegation opens the agent's own timeline. Its steps never become a second feed in the parent.
type Did = { preview?: ToolCall; key: string; live?: boolean } & ({ call: ToolCall } | { thought: string } | Omit<Word, 'key' | 'live'> | { run: string } | { steps: Line[]; now?: Line })
// A stable position lets "Thinking" become the next step in place.
export type Line = Did & { spot: string }
export type Steps = Extract<Line, { steps: Line[] }>

// A step that was blocked because the bot has no access to an app. A person can give it that from the chat.
export const needsAccess = (call?: ToolCall): boolean => call?.status === 'blocked' && !!call.connectionId

const callOf = (item?: object) => item && 'call' in item ? item as { call: ToolCall } : undefined

// What someone does now is the last line of their work, so it stays in place and only its words change. Between two steps the last one stays, still
// in the present tense, as in T3 Code, and so does a thought. After a step that failed, or after words, there is a line of its own. A word about a step that runs, like "Starting
// computer…", is on the line of that step.
function working<I extends object>({ items, word }: { items: I[]; word?: string }): { items: I[]; now?: string } {
  const at = items.map((item) => callOf(item)?.call.status).lastIndexOf('running')
  if (at >= 0) return { items: word === undefined || word === 'Thinking' ? items : items.map((item, index) => index === at ? { ...item, preview: { ...callOf(item)!.call, label: word, past: word, input: undefined } } : item) }
  const last = items.at(-1)
  if (last && 'thought' in last && (word ?? 'Thinking') === 'Thinking') return { items: [...items.slice(0, -1), { ...last, live: true }] }
  if (word !== undefined) return { items: items.map((item) => 'thought' in item && 'live' in item ? { ...item, live: undefined } : item), now: word }
  const step = callOf(last)
  if (step?.call.status !== 'done') return { items, now: 'Thinking' }
  return { items: [...items.slice(0, -1), { ...last!, preview: { ...step.call, status: 'running' } }] }
}

const isLive = (item: object) => 'preview' in item || callOf(item)?.call.status === 'running' || ('live' in item && !!item.live)

// What someone does in one go is one line, as in T3 Code, and opens to its steps. A step or a thought on its own is that line itself.
function inOne({ steps, now }: { steps: Did[]; now?: Word }): Did[] {
  const [first] = steps
  if (!first) return now ? [now] : []
  if (steps.length === 1 && !now) return [first]
  return [{ key: `${first.key}.all`, steps: steps.map((step, index): Line => ({ ...step, spot: `${index}` })), ...now && { now: { ...now, spot: `${steps.length}` } }, ...(now || steps.some(isLive)) && { live: true } }]
}

// Keep each agent where the bot handed off the task, even as the agent's own chat grows.
export function replyList<W extends Place>({ flow, runs = [], live }: { flow: (W | Step)[]; runs?: ListRun[]; live?: { word?: string; use?: StepUse } }): (W | Line[])[] {
  const own = live ? working({ items: flow, word: live.word }) : { items: flow.map((item) => 'live' in item ? { ...item, live: undefined } : item), now: undefined }
  const list: (W | Did)[] = []
  let steps: Did[] = []
  const put = (now?: Word) => { list.push(...inOne({ steps, now })); steps = [] }
  // What needs a person, and what hands work to a coder, stays a line of its own.
  const alone = (call?: ToolCall) => needsAccess(call) || !!call?.coder
  const start = (run: ListRun) => list.push({ key: run.id, run: run.id, live: run.going })
  const placed = new Set(flow.flatMap((item) => 'at' in item ? item.runs ?? [] : []))
  runs.filter(({ id }) => !placed.has(id)).forEach(start)
  for (const item of own.items) {
    if (!('at' in item) && !alone(callOf(item)?.call)) { steps.push(item); continue }
    put()
    if ('at' in item && item.runs) runs.filter(({ id }) => item.runs!.includes(id)).forEach(start)
    else list.push(item)
  }
  // "Thinking" says nothing next to a run that works.
  const quiet = own.now === undefined || own.now === 'Thinking' && list.some(isLive)
  if (live?.use?.coder) put()
  put(quiet ? undefined : { key: 'now', word: own.now!, live: true, ...live?.use })
  return together(list)
}

// Both apps keep the answer and anything that still needs attention outside the fold.
export function staysVisible(runs: ListRun[]) {
  const look = new Set(runs.filter(needsLook).map(({ id }) => id))
  return (item: Line) => 'run' in item ? look.has(item.run) : needsAccess(callOf(item)?.call)
}

// Only visible controls count. A closed group can still remember which child was expanded.
export function openedSteps() {
  const opened = new Map<string, boolean>()
  const read = (id: string) => {
    // When a step becomes a group, carry its open state over once. Its children can then close independently.
    if (id.endsWith('.all') && !opened.has(id) && opened.get(id.slice(0, -4))) opened.set(id, true)
    return opened.get(id)
  }
  return {
    read,
    set: (id: string, value?: boolean) => { if (value === undefined) opened.delete(id); else opened.set(id, value) },
    anyOpen: (reply: string, rows: (Place | Line[])[]) => rows.some((row) => Array.isArray(row) && row.some(({ key }) => read(reply + '.with.' + key))),
  }
}

// What a line of steps says: what is done now while someone works, and then what they did, in T3 Code's words. `call` has its icon.
export function headOf({ steps, now, live }: Steps): { label: string; hint?: string; call?: ToolCall; use?: StepUse; thinks?: true } {
  if (live && now && 'word' in now) return now.tool || now.coder || now.connectionId ? { label: now.word, use: now } : { label: now.word, thinks: true }
  const calls = steps.flatMap((step) => callOf(step)?.call ?? [])
  const preview = live && steps.find((step) => step.preview)?.preview
  if (preview) return { ...shortLine(preview), call: preview }
  const going = live && calls.some(({ status }) => status === 'running') ? liveCall(calls) : undefined
  if (going) return { ...shortLine(going), call: going }
  if (live) return { label: 'Thinking', thinks: true }
  if (calls.length) return { label: summaryOf({ calls }), call: leadOf(calls) }
  return { label: steps.some((step) => 'thought' in step) ? 'Thought' : 'Answered' }
}

// As in T3 mobile, the last timer includes work elsewhere in this chat. A follow-up to the
// same agent is still one chat. An expanded reply already shows the agents working in it.
export function agentLink(runs: (StartedRun & { going: boolean })[], open: boolean, elsewhere: StartedRun[] = []) {
  const own = new Set(runs.map((run) => run.id))
  const other = elsewhere.filter((run) => !own.has(run.id))
  if (!other.length && (open || !runs.length)) return
  const active = runs.filter((run) => run.going).length + other.length
  const count = active || runs.length
  return { runs: [...runs.map(({ id, title, coder }) => ({ id, title, coder })), ...other], active: active > 0, label: `${count}${active ? ' active' : ''} agent${count === 1 ? '' : 's'}` }
}

export const waitingOnAgents = (count: number) => count === 1 ? 'Waiting on a subagent' : `Waiting on ${count} subagents`

// The bot still works on a run's result once the reply itself is saved (`doing`). Its steps stream into the reply, so "Thinking" is all there is to say
// until the next one. Words that are there need no line that says it writes, or what it did before them. An answer can come whole, a moment after it
// began: until there is more than when it began to read (`from`), it thinks.
export function readingNow({ doing, flow, from }: { doing?: string; flow: (Place | Step)[]; from?: number }): { word?: string } | undefined {
  const last = flow.at(-1)
  const old = doing === 'Writing' || flow.some((item) => 'call' in item && labelOf({ ...item.call, status: 'running' }) === doing)
  return old && from !== flow.length && last && 'at' in last && !last.runs ? undefined : {}
}

// Right after the bot's own words it often turns out that they were the last ones, so "Thinking" waits this long before it goes below them.
export const AFTER_WORDS_MS = 700
export function afterWords({ live, flow }: { live?: { word?: string }; flow: (Place | Step)[] }): boolean {
  const last = flow.at(-1)
  return !!live && (live.word ?? 'Thinking') === 'Thinking' && !!last && 'at' in last && !last.runs
}

function together<W extends Place>(list: (W | Did)[]): (W | Line[])[] {
  let spot = 0
  const rows: (W | Line[])[] = []
  for (const item of list) {
    if ('at' in item) {
      rows.push(item)
      continue
    }
    // The step that starts a run becomes the line of that run where it stands.
    const line: Line = { ...item, spot: `bot-${spot++}` }
    const last = rows.at(-1)
    if (Array.isArray(last)) last.push(line)
    else rows.push([line])
  }
  return rows
}

// Nothing a person sees of a line changed.
export const sameLine = (before: object, after: object): boolean => {
  const [old, now] = [before, after].map((each) => Object.entries(each).filter(([, value]) => value !== undefined)) as [[string, unknown][], [string, unknown][]]
  return old.length === now.length && old.every(([name, value], at) => name === now[at]![0] && same(value, now[at]![1]))
}

const same = (before: unknown, after: unknown) => before === after || (isObject(before) && isObject(after) && sameLine(before, after))
const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null
