import { isCoder, type Coder } from '@openhut/common/agents/agent.ts'

type Said = { id: string; role: string; metadata?: unknown }
type Turn = { agentId: string; state: 'queued' | 'running' }

export type ThreadRow<T extends Said> = { kind: 'message'; message: T; live: boolean; queued?: boolean } | { kind: 'pending'; agentId: string; state: 'queued' | 'starting' }

const metaOf = (message: Said) => (message.metadata ?? {}) as { to?: unknown; agentId?: unknown }
export const authorOf = (message: Said, lead: string): string => typeof metaOf(message).agentId === 'string' ? String(metaOf(message).agentId) : lead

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

export function threadRows<T extends Said>({ stored, live, optimistic, queued = [], lead, turns, busy }: { stored: T[]; live?: T; optimistic: T[]; queued?: T[]; lead: string; turns: Turn[]; busy: boolean }): ThreadRow<T>[] {
  const later = live ? stored.filter((message) => message.role === 'user' && message.id > live.id) : []
  // A refetch can land a frame before the effect which clears the local queue.
  const saved = new Set(stored.filter((message) => message.role === 'user').map(messageRef))
  const after = [...later, ...queued.filter((message) => !saved.has(messageRef(message)))].map((message) => ({ kind: 'message' as const, message, live: false, queued: true }))
  return [...answering({ base: [...stored.filter((message) => !later.includes(message)), ...optimistic], live, lead, turns, busy }), ...after]
}

function answering<T extends Said>({ base, live, lead, turns, busy }: { base: T[]; live?: T; lead: string; turns: Turn[]; busy: boolean }): ThreadRow<T>[] {
  const asked = base.map((message) => message.role).lastIndexOf('user')
  const head: ThreadRow<T>[] = inOrder({ said: base.slice(0, asked + 1), lead }).map((message) => ({ kind: 'message', message, live: false }))
  const replies = base.slice(asked + 1)
  if (asked < 0) return [...head, ...replies.map((message) => ({ kind: 'message' as const, message, live: false })), ...live ? [{ kind: 'message' as const, message: live, live: true }] : []]
  const addressed = addressedBy(base[asked], lead)
  const rank = rankIn(addressed)
  const answered = new Set(replies.map((message) => authorOf(message, lead)))
  const working = new Set(turns.map((turn) => turn.agentId))
  const streamed = live && (!answered.has(authorOf(live, lead)) || working.has(authorOf(live, lead))) ? live : undefined
  const tail: { agentId: string; at: number; row: ThreadRow<T> }[] = replies.map((message, at) => ({ agentId: authorOf(message, lead), at, row: { kind: 'message', message, live: false } }))
  if (streamed) tail.push({ agentId: authorOf(streamed, lead), at: tail.length, row: { kind: 'message', message: streamed, live: true } })
  for (const agentId of new Set([...addressed, ...working])) {
    if ((answered.has(agentId) && !working.has(agentId)) || (streamed && authorOf(streamed, lead) === agentId)) continue
    const mine = turns.filter((turn) => turn.agentId === agentId)
    if (!busy && !mine.length) continue
    const state = mine.length && mine.every((turn) => turn.state === 'queued') ? 'queued' : 'starting'
    tail.push({ agentId, at: tail.length, row: { kind: 'pending', agentId, state } })
  }
  tail.sort((a, b) => rank(a.agentId) - rank(b.agentId) || a.at - b.at)
  return [...head, ...tail.map((each) => each.row)]
}

export const coderOf = (said: Said[]): Coder | undefined => said.map((message) => (message.metadata as { coder?: unknown } | undefined)?.coder).find(isCoder)
export const workingRuns = (runs: { id: string; to: Coder | 'thread'; state: string }[] = []): { id: string; coder: Coder }[] => runs.flatMap((run) => run.to !== 'thread' && run.state === 'working' ? [{ id: run.id, coder: run.to }] : [])
export const askerOf = (message: Said): string | undefined => { const id = (message.metadata as { asked?: { agentId?: unknown } } | undefined)?.asked?.agentId; return typeof id === 'string' ? id : undefined }

export function senderOf({ message, people }: { message: Said; people: { id: string; email: string }[] }): string | undefined {
  const { asker, author } = (message.metadata ?? {}) as { asker?: unknown; author?: unknown }
  return people.find((person) => person.id === asker)?.email ?? (typeof author === 'string' ? author : undefined)
}

export const asCoder = <T extends Said>(message: T, coder?: Coder): T => coder && message.role === 'assistant' ? { ...message, metadata: { ...(message.metadata ?? {}), coder } } : message

export function tabMark({ said = [], ran, lead, viewer }: { said?: Said[]; ran?: Coder | 'thread'; lead: string; viewer: string }): Coder | 'face' | 'thread' {
  const coder = coderOf(said) ?? (ran === 'thread' ? undefined : ran)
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

const rankIn = (addressed: string[]) => (agentId: string) => addressed.includes(agentId) ? addressed.indexOf(agentId) : addressed.length

function inOrder<T extends Said>({ said, lead }: { said: T[]; lead: string }): T[] {
  const out: T[] = []
  let group: T[] = []
  let rank = rankIn([lead])
  const flush = () => { out.push(...group.map((message, at) => ({ message, at })).sort((a, b) => rank(authorOf(a.message, lead)) - rank(authorOf(b.message, lead)) || a.at - b.at).map((each) => each.message)); group = [] }
  for (const message of said) {
    if (message.role !== 'user') { group.push(message); continue }
    flush()
    out.push(message)
    rank = rankIn(addressedBy(message, lead))
  }
  flush()
  return out
}
