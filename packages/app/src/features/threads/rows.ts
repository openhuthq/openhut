type Said = { id: string; role: string; metadata?: unknown }
type Turn = { agentId: string; state: 'queued' | 'running' }

export type ThreadRow<T extends Said> = { kind: 'message'; message: T; live: boolean } | { kind: 'pending'; agentId: string; state: 'queued' | 'starting' }

const metaOf = (message: Said) => (message.metadata ?? {}) as { to?: unknown; agentId?: unknown }
export const authorOf = (message: Said, lead: string): string => typeof metaOf(message).agentId === 'string' ? String(metaOf(message).agentId) : lead

export function threadRows<T extends Said>({ stored, live, optimistic, lead, turns, busy }: { stored: T[]; live?: T; optimistic: T[]; lead: string; turns: Turn[]; busy: boolean }): ThreadRow<T>[] {
  const base = [...stored, ...optimistic]
  const asked = base.map((message) => message.role).lastIndexOf('user')
  const head: ThreadRow<T>[] = base.slice(0, asked + 1).map((message) => ({ kind: 'message', message, live: false }))
  const replies = base.slice(asked + 1)
  if (asked < 0) return [...head, ...replies.map((message) => ({ kind: 'message' as const, message, live: false })), ...live ? [{ kind: 'message' as const, message: live, live: true }] : []]
  const to = metaOf(base[asked]).to
  const addressed = Array.isArray(to) && to.length ? to.filter((id): id is string => typeof id === 'string') : [lead]
  const rank = (agentId: string) => addressed.includes(agentId) ? addressed.indexOf(agentId) : addressed.length
  const answered = new Set(replies.map((message) => authorOf(message, lead)))
  const streamed = live && !answered.has(authorOf(live, lead)) ? live : undefined
  const tail: { agentId: string; at: number; row: ThreadRow<T> }[] = replies.map((message, at) => ({ agentId: authorOf(message, lead), at, row: { kind: 'message', message, live: false } }))
  if (streamed) tail.push({ agentId: authorOf(streamed, lead), at: tail.length, row: { kind: 'message', message: streamed, live: true } })
  for (const agentId of addressed) {
    if (answered.has(agentId) || (streamed && authorOf(streamed, lead) === agentId)) continue
    const mine = turns.filter((turn) => turn.agentId === agentId)
    if (!busy && !mine.length) continue
    const state = mine.length && mine.every((turn) => turn.state === 'queued') ? 'queued' : 'starting'
    tail.push({ agentId, at: tail.length, row: { kind: 'pending', agentId, state } })
  }
  tail.sort((a, b) => rank(a.agentId) - rank(b.agentId) || a.at - b.at)
  return [...head, ...tail.map((each) => each.row)]
}
