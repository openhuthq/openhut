import { isCoder, type Coder } from '@openhut/common/bots/bot.ts'

type Said = { id: string; role: string; metadata?: unknown }
type Turn = { agentId: string; state: 'queued' | 'running' }

export type ThreadRow<T extends Said> = { kind: 'message'; message: T; live: boolean; queued?: boolean } | { kind: 'pending'; agentId: string; state: 'queued' | 'starting' }

const metaOf = (message: Said) => (message.metadata ?? {}) as { to?: unknown; agentId?: unknown }
const authorOf = (message: Said, lead: string): string => typeof metaOf(message).agentId === 'string' ? String(metaOf(message).agentId) : lead

export function continuesReply(previous: ThreadRow<Said> | undefined, current: Said, lead: string) {
  if (previous?.kind !== 'message' || previous.message.role !== 'assistant' || current.role !== 'assistant') return false
  const before = previous.message
  const elapsed = sentAt(current.id) - sentAt(before.id)
  return elapsed >= 0 && elapsed <= 10 * 60_000 && authorOf(before, lead) === authorOf(current, lead) && coderOf([before]) === coderOf([current])
}

export const sentAt = (id: string) => id.startsWith('msg_') ? parseInt(id.slice(4, 13), 36) : Infinity

export type Delivery = 'queued' | 'steering' | 'steered' | 'read' | 'waiting'

export function messageRef(message: Said): string {
  const ref = (message.metadata as { ref?: unknown } | undefined)?.ref
  return typeof ref === 'string' && ref ? ref : message.id
}

export function queuedDelivery({ messages, ref }: { messages?: Said[]; ref: string }) {
  if (!messages) return 'unknown'
  return messages.some((message) => message.role === 'user' && messageRef(message) === ref) ? 'sent' : 'failed'
}

export function deliveryOf(message: Said, queued: boolean, steered: boolean): Delivery | undefined {
  const meta = message.metadata as { followUp?: boolean; read?: boolean } | undefined
  if (message.role !== 'user') return
  if (meta?.followUp && meta.read) return steered ? 'steered' : 'read'
  if (steered) return 'steering'
  if (queued) return 'queued'
  if (meta?.followUp) return 'waiting'
}

export function threadRows<T extends Said>({ stored, live, runId, optimistic, queued = [], lead, turns, busy }: { stored: T[]; runId?: string; live?: T; optimistic: T[]; queued?: T[]; lead: string; turns: Turn[]; busy: boolean }): ThreadRow<T>[] {
  const anchor = live?.id ?? runId
  const later = anchor ? stored.filter((message) => message.role === 'user' && message.id > anchor) : []
  // A refetch can land a frame before the effect which clears the local queue.
  const saved = new Set(stored.filter((message) => message.role === 'user').map(messageRef))
  const after = [...later, ...queued.filter((message) => !saved.has(messageRef(message)))].map((message) => ({ kind: 'message' as const, message, live: false, queued: true }))
  return [...answering({ base: [...stored.filter((message) => !later.includes(message)), ...optimistic], live, lead, turns, busy }), ...after]
}

function answering<T extends Said>({ base, live, lead, turns, busy }: { base: T[]; live?: T; lead: string; turns: Turn[]; busy: boolean }): ThreadRow<T>[] {
  const asked = base.map((message) => message.role).lastIndexOf('user')
  const head: ThreadRow<T>[] = base.slice(0, asked + 1).map((message) => ({ kind: 'message', message, live: false }))
  const replies = base.slice(asked + 1)
  if (asked < 0) return [...head, ...replies.map((message) => ({ kind: 'message' as const, message, live: false })), ...live ? [{ kind: 'message' as const, message: live, live: true }] : []]
  const addressed = addressedBy(base[asked], lead)
  const answered = new Set(replies.map((message) => authorOf(message, lead)))
  const working = new Set(turns.map((turn) => turn.agentId))
  const streamed = live && (!answered.has(authorOf(live, lead)) || working.has(authorOf(live, lead))) ? live : undefined
  const tail: ThreadRow<T>[] = replies.map((message) => ({ kind: 'message', message, live: false }))
  if (streamed) tail.push({ kind: 'message', message: streamed, live: true })
  for (const botId of new Set([...addressed, ...working])) {
    if ((answered.has(botId) && !working.has(botId)) || (streamed && authorOf(streamed, lead) === botId)) continue
    const mine = turns.filter((turn) => turn.agentId === botId)
    if (!busy && !mine.length) continue
    const state = mine.length && mine.every((turn) => turn.state === 'queued') ? 'queued' : 'starting'
    tail.push({ kind: 'pending', agentId: botId, state })
  }
  return [...head, ...tail]
}

export const coderOf = (said: Said[]): Coder | undefined => said.map((message) => (message.metadata as { coder?: unknown } | undefined)?.coder).find(isCoder)
export const askerOf = (message: Said): string | undefined => { const id = (message.metadata as { asked?: { agentId?: unknown } } | undefined)?.asked?.agentId; return typeof id === 'string' ? id : undefined }

export function senderOf({ message, people }: { message: Said; people: { id: string; email: string }[] }): string | undefined {
  const { asker, author } = (message.metadata ?? {}) as { asker?: unknown; author?: unknown }
  return people.find((person) => person.id === asker)?.email ?? (typeof author === 'string' ? author : undefined)
}

export const asCoder = <T extends Said>(message: T, coder?: Coder): T => coder && message.role === 'assistant' ? { ...message, metadata: { ...(message.metadata ?? {}), coder } } : message

export function tabMark({ said = [], ran, lead, viewer }: { said?: Said[]; ran?: Coder; lead: string; viewer: string }): Coder | 'face' | 'thread' {
  const coder = coderOf(said) ?? ran
  if (coder) return coder
  return lead === viewer ? 'thread' : 'face'
}

export function leadAsked({ said, lead }: { said: Said[]; lead: string }): boolean {
  return said.some((message) => message.role === 'user' ? addressedBy(message, lead).includes(lead) : authorOf(message, lead) === lead)
}

function addressedBy(message: Said, lead: string): string[] {
  const to = metaOf(message).to
  return Array.isArray(to) && to.length ? to.filter((id): id is string => typeof id === 'string') : [lead]
}
