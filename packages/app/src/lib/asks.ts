import type { ComponentType, ReactNode } from 'react'
import type { Agent } from '@openhut/common/agents/agent.ts'
import type { Ask } from '@openhut/common/asks/ask.ts'

export type AskRow = ComponentType<{ agent: Agent; ask: Ask; compact: boolean }>
export type AskExtra = ComponentType<{ agent: Agent; ask: Ask }>
export type AskIcon = (props: { ask: Ask }) => ReactNode
export type AskKinds = { rows: Record<string, AskRow | undefined>; extras: Record<string, AskExtra | undefined>; cards: Record<string, AskExtra | undefined>; icons: Record<string, AskIcon | undefined> }

export type DiffLine = { kind: 'gone' | 'added' | 'same'; text: string }

export function lineDiff({ before, after }: { before: string; after: string }): DiffLine[] {
  const old = before.split('\n').filter((line) => line.trim())
  const next = after.split('\n')
  const gone = old.filter((line) => !next.includes(line)).map((text): DiffLine => ({ kind: 'gone', text }))
  return [...gone, ...next.map((text): DiffLine => ({ kind: !old.includes(text) && text.trim() ? 'added' : 'same', text }))]
}

export function changedLines({ before, after }: { before: string; after: string }): { lines: DiffLine[]; removed: number; added: number; unchanged: number } {
  const all = lineDiff({ before, after })
  const lines = all.filter((line) => line.kind !== 'same')
  const removed = lines.filter((line) => line.kind === 'gone').length
  return { lines, removed, added: lines.length - removed, unchanged: all.filter((line) => line.kind === 'same' && line.text.trim()).length }
}

export type AgentChange = { agent: string; name?: string; summary?: string; instructions?: string }

export function agentChangeOf(ask: Pick<Ask, 'input'>): AgentChange {
  const text = (key: string) => typeof ask.input[key] === 'string' ? ask.input[key] : undefined
  return { agent: text('agent') ?? '', name: text('name'), summary: text('summary'), instructions: text('instructions') }
}

export function undoable(ask: Pick<Ask, 'input'>): boolean {
  return ask.input.destructive === true
}

export function webhookOf<T extends { name: string }>({ ask, webhooks }: { ask: Pick<Ask, 'status' | 'input'>; webhooks: T[] }): T | undefined {
  return ask.status === 'done' ? webhooks.filter((each) => each.name === ask.input.name).at(-1) : undefined
}

export type ToolChoice = 'always' | 'once' | 'decline'

export function toolChoices(ask: Pick<Ask, 'input'>): ToolChoice[] {
  return undoable(ask) ? ['once', 'decline'] : ['always', 'once', 'decline']
}

export function toolAnswer(choice: ToolChoice): { verb: 'approvals' | 'declines'; body: object } {
  if (choice === 'decline') return { verb: 'declines', body: {} }
  return { verb: 'approvals', body: { answer: { always: choice === 'always' } } }
}

export function toolOutcome(ask: Pick<Ask, 'status' | 'input'>): string | undefined {
  if (ask.status === 'done') return ask.input.always === true ? 'Always allowed' : 'Allowed once'
  if (ask.status === 'declined') return 'Declined'
  if (ask.status === 'expired') return 'Expired'
  return undefined
}

export function askLine({ note, description }: Pick<Ask, 'note' | 'description'>): string {
  return note ? `You said: ${note}` : description
}

export function toolDetails(ask: Pick<Ask, 'input'>): string[] {
  const args = ask.input.arguments && typeof ask.input.arguments === 'object' ? Object.entries(ask.input.arguments).flatMap(([key, value]) => `${key}: ${typeof value === 'string' ? value : JSON.stringify(value, null, 2)}`.split('\n')) : []
  return [String(ask.input.name ?? ask.input.tool ?? ''), ...args]
}

const HIDDEN = new Set(['id', 'botToken', 'tool', 'action'])

export function askDetails({ input, fields }: { input: Record<string, unknown>; fields: string[] }): [string, unknown][] {
  return Object.entries(input).filter(([key, value]) => !HIDDEN.has(key) && !key.endsWith('Id') && !fields.includes(key) && value !== undefined)
}
