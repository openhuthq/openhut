import type { ChatCall, ToolCall, ToolProgress, Work } from '@openhut/common/threads/thread.ts'
import type { BotLive } from '@openhut/common/live.ts'
import { LIVE_WORD } from './stage.ts'
import { toolLabel } from '../../lib/tool-label.ts'
import { durationOf, plainStep, summaryOf, troubleOf } from '@openhut/common/threads/summary.ts'

export { durationOf, plainStep, summaryOf, troubleOf }

type Step = { key: string; tool: string; title: string; detail?: string; count: number; done: boolean; call?: ChatCall }
export type StepKind = 'code' | 'web' | 'file' | 'memory' | 'connection' | 'find' | 'task' | 'other'

export function stepsOf(events: ToolProgress[]): Step[] {
  const steps: Step[] = []
  const byId = new Map<string, Step>()
  for (const event of events) {
    if (hidden(event.tool ?? event.name ?? event.label ?? 'tool')) continue
    const id = typeof event.toolCallId === 'string' ? event.toolCallId : undefined
    const known = id ? byId.get(id) : undefined
    if (known) {
      if (event.status === 'completed') known.done = true
      continue
    }
    const step = stepOf({ event, key: id ?? String(steps.length) })
    if (id) byId.set(id, step)
    steps.push(step)
  }
  return steps.reduce<Step[]>((merged, step) => {
    const last = merged.at(-1)
    if (last && !last.detail && !step.detail && last.title === step.title) merged[merged.length - 1] = { ...last, count: last.count + 1, done: last.done && step.done }
    else merged.push(step)
    return merged
  }, [])
}

export function attachCalls({ steps, calls }: { steps: Step[]; calls: ChatCall[] }): ChatCall[] {
  const left: ChatCall[] = []
  for (const call of calls) {
    if (hidden(call.tool)) continue
    const step = steps.find((candidate) => !candidate.call && candidate.title === call.tool)
    if (step) step.call = call
    else left.push(call)
  }
  return left
}

export function orbOf(tool: string): 'searching' | 'working' {
  return ['web', 'find'].includes(kindOf(tool)) ? 'searching' : 'working'
}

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

const HIDDEN = new Set(['list_tools', 'describe_tool', 'read_skill', 'get_self'])

function hidden(tool: string) {
  return HIDDEN.has(shortName(tool))
}

const ARGUMENT_LABELS = new Set(['ask_to_connect'])

function stepOf({ event, key }: { event: ToolProgress; key: string }): Step {
  const tool = event.tool ?? event.name ?? event.label ?? 'tool'
  const label = event.label?.trim()
  const named = label && label !== tool && /^[\w.-]{1,64}$/.test(label) && !ARGUMENT_LABELS.has(shortName(tool))
  return {
    key,
    tool,
    title: named ? label : shortName(tool),
    detail: label && label !== tool && !named && !ARGUMENT_LABELS.has(shortName(tool)) ? label : undefined,
    count: 1,
    done: event.status === 'completed',
  }
}

function shortName(tool: string) {
  return tool.split('__').at(-1) || tool
}

export function splitLive({ work, live }: { work: Work; live: boolean }): { finished: Work; running: ToolCall | undefined } {
  const running = live ? work.calls.filter((call) => call.status === 'running').at(-1) : undefined
  return { finished: running ? { ...work, calls: work.calls.filter((call) => call.status !== 'running') } : work, running }
}

export function workSummary(work: Work, now?: ToolCall) {
  const { failed, blocked } = troubleOf(work)
  const title = now ? plainStep(now).label : summaryOf({ ...work, calls: work.calls.map(plainStep) })
  const count = now && work.calls.length > 1 ? `${work.calls.length} steps` : undefined
  const duration = work.ms >= 1000 ? durationOf(work.ms) : undefined
  const trouble = [failed && `${failed} failed`, blocked && `${blocked} blocked`].filter(Boolean).join(' · ')
  const label = [title, count, duration, trouble].filter(Boolean).join(' · ')
  return { title, count, duration, trouble, label }
}

type Square = { key: string; call: ToolCall; count: number }

export function runsOf(calls: ToolCall[]): ToolCall[][] {
  return calls.reduce<ToolCall[][]>((runs, call) => {
    const last = runs.at(-1)?.at(-1)
    if (last && last.status === 'done' && call.status === 'done' && last.tool === call.tool && last.past === call.past) runs.at(-1)?.push(call)
    else runs.push([call])
    return runs
  }, [])
}

export function stackOf(calls: ToolCall[], max = 5): { hidden: number; squares: Square[] } {
  const squares = runsOf(calls).map((run) => ({ key: run[0].id, call: run[run.length - 1], count: run.length }))
  return { hidden: squares.slice(0, -max).reduce((sum, square) => sum + square.count, 0), squares: squares.slice(-max) }
}

export function withoutCards(work: Work): Work | undefined {
  const calls = work.calls.filter((call) => call.status !== 'asked')
  return calls.length || work.error !== undefined ? { ...work, calls } : undefined
}

export const CUT_OFF = 'This reply stopped before it finished. Ask again.'

export function endedWork(work: Work): Work {
  if (!work.calls.some((call) => call.status === 'running')) return work
  return { ...work, error: work.error ?? CUT_OFF, calls: work.calls.map((call) => call.status === 'running' ? { ...call, status: 'failed' as const } : call) }
}

export function legacyWork({ events, calls }: { events: ToolProgress[]; calls: ChatCall[] }): Work | undefined {
  const steps = stepsOf(events)
  const left = attachCalls({ steps, calls }).map((call, index): Step => ({ key: `call${index}`, tool: call.tool, title: call.tool, count: 1, done: true, call }))
  const all = [...steps, ...left].flatMap((step) => Array.from({ length: step.count }, (_, index): ToolCall => ({
    id: `${step.key}.${index}`, tool: step.title, app: step.call?.connectionName ?? null, kind: 'other',
    label: capital(toolLabel(step.title, 'now')), past: toolLabel(step.title), ...step.detail && { input: step.detail },
    ms: step.call?.ms ?? 0, status: step.call ? LEGACY[step.call.outcome] : 'done',
  })))
  return all.length ? { calls: all, ms: 0 } : undefined
}

const LEGACY = { allowed: 'done', asked: 'asked', denied: 'blocked', failed: 'failed' } as const

function capital(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1)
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
  const value = /^\s*\{\s*"[^"]+":\s*"((?:[^"\\]|\\.)*)"/.exec(input)?.[1]
  if (value === undefined && /^\s*[{[]/.test(input)) return undefined
  return (value ?? input).split('\n').find((line) => line.trim())?.trim()
}

export function inputShown(input: string) {
  const text = input.trim()
  return text && text !== '{}' && text !== hintOf(input) ? input : undefined
}

export function withoutRetry(error: string): string {
  return error.replace(/\s*Retry, or (\w)/, (_, first: string) => ` ${first.toUpperCase()}`).replace(/\s*Retry\.$/, '')
}

export function stillFailing(error: string): string {
  return error.replace(/ isn’t answering\b/, ' still isn’t answering').replace(/ couldn’t answer\b/, ' still couldn’t answer')
}

export function errorParts(error: string): { head: string; hint: string } {
  const at = error.search(/(?<=[.!?])\s+(Retry|Start)\b/)
  return at < 0 ? { head: error, hint: '' } : { head: error.slice(0, at), hint: error.slice(at).trim() }
}

// The model's latest thinking step, as the status line shows it: its last line, without Markdown marks.
export function headingOf(text: string): string | undefined {
  const line = text.split('\n').map((each) => each.replace(/[*#_`]/g, '').trim()).filter(Boolean).at(-1)
  return line?.replace(/[.…:]+$/, '').slice(0, 120) || undefined
}

export function liveActivity({ step, thought, presence, botId, running }: {
  step?: string; thought?: string; presence?: BotLive; botId: string; running?: ToolCall
}) {
  const update = presence && presence.state !== 'thinking' ? presence.step : thought ?? presence?.step
  const description = step || update || LIVE_WORD[presence?.state ?? 'idle']
  const clean = (text: string) => text.trim().replace(/\s+/g, ' ')
  const sameBot = !presence?.agentId || presence.agentId === botId
  const inline = !!running && sameBot && !!(step || update) && !!clean(description) && clean(description) === clean(running.label)
  return { description, inline }
}
