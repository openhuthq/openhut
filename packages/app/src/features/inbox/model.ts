import * as z from 'zod/mini'
import type { Ask } from '@openhut/common/asks/ask.ts'
import type { Answer } from '@/lib/queries/asks'

const Card = z.object({
  icon: z.optional(z.string()),
  title: z.string(),
  text: z.optional(z.string()),
  draft: z.optional(z.string()),
  actions: z.array(z.object({
    label: z.string(),
    reply: z.string(),
    icon: z.optional(z.string()),
    hint: z.catch(z.optional(z.string()), undefined),
    recommended: z.catch(z.optional(z.boolean()), undefined),
  })),
})
export type Card = z.infer<typeof Card>

const Replied = z.object({ answer: z.object({ reply: z.string() }) })
const STATUS = { approvals: 'done', declines: 'declined', undos: 'undone', reminders: 'open' } as const
const DRAFT = '{draft}'

export function cardOf(ask: Pick<Ask, 'input'>): Card | undefined {
  return z.safeParse(Card, ask.input).data
}

export function hinted(card: Pick<Card, 'actions'>): boolean {
  return card.actions.some((action) => action.hint?.trim())
}

export function replyOf({ reply, draft, edited }: { reply: string; draft: string; edited: boolean }): string {
  if (reply.includes(DRAFT)) return reply.replaceAll(DRAFT, () => draft)
  return edited ? `${reply}\n\n${draft}` : reply
}

export function shortReply({ reply, label }: Pick<Card['actions'][number], 'reply' | 'label'>): string {
  return reply.replace(/:?\s*\{draft\}/g, '').trim() || label
}

export function saidOf({ verb, said }: Pick<Answer, 'verb' | 'said'>): string {
  if (said && verb !== 'reminders') return `You: ${said}`
  if (verb === 'reminders') return `Back ${said ?? 'later'}`
  return verb === 'declines' ? 'Dismissed' : 'You: Approved'
}

export function tooLate({ answer, answered }: { answer: Pick<Answer, 'verb' | 'body'>; answered: Pick<Ask, 'status' | 'note'> }): { title: string; note: string } | undefined {
  if (answered.status === 'expired') return { title: 'This expired', note: 'Your answer came too late, so nothing was done.' }
  const reply = z.safeParse(Replied, answer.body).data?.answer.reply
  const yours = answered.status === STATUS[answer.verb] && (reply === undefined || answered.note === reply.trim())
  return yours ? undefined : { title: 'Already answered', note: 'Someone answered first, so yours wasn’t sent.' }
}

export function keepOrder({ seen, asks }: { seen: Ask[]; asks: Ask[] }): Ask[] {
  const now = new Map(asks.map((ask) => [ask.id, ask]))
  const known = new Set(seen.map((ask) => ask.id))
  const next = [...seen.map((ask) => now.get(ask.id) ?? ask), ...asks.filter((ask) => !known.has(ask.id))]
  return next.length === seen.length && next.every((ask, index) => ask === seen[index]) ? seen : next
}

export function openAfter({ order, live, open }: { order: string[]; live: Set<string>; open: string | null | undefined }): string | null | undefined {
  if (open === null || (open && live.has(open))) return open
  const from = open ? order.indexOf(open) : -1
  return order.slice(from + 1).find((id) => live.has(id)) ?? order.find((id) => live.has(id))
}
