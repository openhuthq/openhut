import type { ChatCall, ToolCall, ToolProgress, Work } from '@openhut/common/threads/thread.ts'
import { toolLabel } from '../../lib/tool-label.ts'
import { headingOf, kindOf, labelOf, liveCall, plainStep, summaryOf, triedOnly, troubleLine, type StepKind } from '@openhut/common/threads/summary.ts'

export { headingOf, kindOf, labelOf, liveCall, plainStep, triedOnly, troubleLine, type StepKind }

type Step = { key: string; tool: string; title: string; detail?: string; count: number; done: boolean; call?: ChatCall }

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

const LINE_ROOM = 80

export const didLine = (calls: ToolCall[]): string => summaryOf({ calls: calls.map(plainStep), ms: 0 }, LINE_ROOM)

// One icon for each app or kind of work, however often it was used.
export function toolsOf(calls: ToolCall[]): ToolCall[] {
  const tools = new Map<string, ToolCall>()
  for (const call of calls) tools.set(call.connectionId ?? kindOf(call.tool), call)
  return [...tools.values()]
}

export function withoutCards(work: Work): Work | undefined {
  const calls = work.calls.filter((call) => call.status !== 'asked')
  return calls.length || work.error !== undefined ? { ...work, calls } : undefined
}

export const CUT_OFF = 'This reply stopped before it finished. Ask again.'

export function endedWork({ work, carriesOn, stopped }: { work: Work; carriesOn?: boolean; stopped?: boolean }): Work {
  if (!work.calls.some((call) => call.status === 'running')) return work
  const cut = stopped ? 'stopped' as const : 'failed' as const
  const calls = work.calls.map((call) => call.status === 'running' ? { ...call, status: carriesOn ? 'done' as const : cut } : call)
  return carriesOn || stopped ? { ...work, calls } : { ...work, calls, error: work.error ?? CUT_OFF }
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
