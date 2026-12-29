import type { ComponentType, ReactNode } from 'react'
import * as z from 'zod/mini'
import type { Bot } from '@openhut/common/bots/bot.ts'
import type { Ask } from '@openhut/common/asks/ask.ts'

export type AskRow = ComponentType<{ bot: Bot; ask: Ask; row?: boolean }>
export type AskView = ComponentType<{ bot: Bot; ask: Ask }>
export type AskIcon = (props: { ask: Ask }) => ReactNode
// `here` picks the requests that belong at one place in the chat. A linked request is the one its address names.
export type PendingProps = { bot: Bot; threadId: string; shown: Set<string>; here: (ask: Ask, linked: boolean) => boolean }
export type AskKinds = { rows: Record<string, AskRow | undefined>; cards: Record<string, AskView | undefined>; icons: Record<string, AskIcon | undefined> }

export function mayAnswer({ bot, ask }: { bot: Pick<Bot, 'canEdit'>; ask: Pick<Ask, 'yours' | 'anyone'> }): boolean {
  return ask.yours ?? (bot.canEdit || ask.anyone)
}

export function waitingFor({ bot, ask, nameOf }: { bot: Pick<Bot, 'name' | 'owner' | 'canEdit'>; ask: Pick<Ask, 'anyone'>; nameOf: (email: string) => string }): string {
  if (ask.anyone) return 'Waiting for the person who was asked'
  if (bot.canEdit) return 'Waiting for an admin'
  return `Waiting for ${bot.owner ? nameOf(bot.owner) : `${bot.name}’s owner`}`
}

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

export function undoable(ask: Pick<Ask, 'input'>): boolean {
  return ask.input.destructive === true
}

export type ToolChoice = 'always' | 'once' | 'decline'

export function toolChoices(): ToolChoice[] {
  return ['once', 'decline', 'always']
}

export function toolAnswer(choice: ToolChoice): { verb: 'approvals' | 'declines'; body: object } {
  if (choice === 'decline') return { verb: 'declines', body: {} }
  return { verb: 'approvals', body: { answer: { always: choice === 'always' } } }
}

const DONE: Record<string, string | undefined> = { add_secret: 'Key saved', add_app_key: 'Key saved', publish_app: 'Published', unpublish_app: 'Unpublished', delete_app: 'Deleted', add_connection: 'Connected', send_card: 'Answered', update_self: 'Applied' }
const CLOSED = { declined: 'Declined', expired: 'Expired', undone: 'Undone' }

export function outcomeOf({ kind, status, note, input }: Pick<Ask, 'kind' | 'status' | 'note' | 'input'>): string | undefined {
  if (status === 'open') return undefined
  if (status !== 'done') return note ? `${CLOSED[status]}: ${note}` : CLOSED[status]
  if (kind === 'call_tool') return input.always === true ? 'Always allowed' : 'Allowed once'
  return note ?? DONE[kind] ?? 'Approved'
}

const SETTLED = { approvals: 'done', declines: 'declined', undos: 'undone' } as const
const Said = z.object({ note: z.optional(z.string()), answer: z.optional(z.object({ reply: z.optional(z.string()), always: z.optional(z.boolean()) })) })

export function answeredBy({ verb, body }: { verb: keyof typeof SETTLED; body: object }): (ask: Ask) => Partial<Ask> {
  const { note, answer } = z.safeParse(Said, body).data ?? {}
  return (ask) => ({
    status: SETTLED[verb], yours: false, note: answer?.reply ?? note ?? ask.note,
    ...answer?.always !== undefined && { input: { ...ask.input, always: answer.always } },
  })
}
