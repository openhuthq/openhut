type Said = { id: string; role: string; metadata?: unknown }
type Turn = { agentId: string; state: 'queued' | 'running' }

export type ThreadRow<T extends Said> = { kind: 'message'; message: T; live: boolean } | { kind: 'pending'; agentId: string; state: 'queued' | 'starting' } | { kind: 'asleep'; agentId: string }

const metaOf = (message: Said) => (message.metadata ?? {}) as { to?: unknown; agentId?: unknown }
export const authorOf = (message: Said, lead: string): string => typeof metaOf(message).agentId === 'string' ? String(metaOf(message).agentId) : lead

export function threadRows<T extends Said>({ stored, live, optimistic, lead, turns, busy, stopped = [] }: { stored: T[]; live?: T; optimistic: T[]; lead: string; turns: Turn[]; busy: boolean; stopped?: string[] }): ThreadRow<T>[] {
  const base = [...stored, ...optimistic]
  const asked = base.map((message) => message.role).lastIndexOf('user')
  const head: ThreadRow<T>[] = inOrder({ said: base.slice(0, asked + 1), lead }).map((message) => ({ kind: 'message', message, live: false }))
  const replies = base.slice(asked + 1)
  if (asked < 0) return [...head, ...replies.map((message) => ({ kind: 'message' as const, message, live: false })), ...live ? [{ kind: 'message' as const, message: live, live: true }] : []]
  const addressed = addressedBy(base[asked], lead)
  const rank = rankIn(addressed)
  const answered = new Set(replies.map((message) => authorOf(message, lead)))
  const streamed = live && !answered.has(authorOf(live, lead)) ? live : undefined
  const tail: { agentId: string; at: number; row: ThreadRow<T> }[] = replies.map((message, at) => ({ agentId: authorOf(message, lead), at, row: { kind: 'message', message, live: false } }))
  if (streamed) tail.push({ agentId: authorOf(streamed, lead), at: tail.length, row: { kind: 'message', message: streamed, live: true } })
  for (const agentId of addressed) {
    if (answered.has(agentId) || (streamed && authorOf(streamed, lead) === agentId)) continue
    const mine = turns.filter((turn) => turn.agentId === agentId)
    if (!mine.length && stopped.includes(agentId)) {
      tail.push({ agentId, at: tail.length, row: { kind: 'asleep', agentId } })
      continue
    }
    if (!busy && !mine.length) continue
    const state = mine.length && mine.every((turn) => turn.state === 'queued') ? 'queued' : 'starting'
    tail.push({ agentId, at: tail.length, row: { kind: 'pending', agentId, state } })
  }
  tail.sort((a, b) => rank(a.agentId) - rank(b.agentId) || a.at - b.at)
  const shown = new Set(tail.map((each) => each.agentId))
  const waiting = stopped.filter((agentId) => !shown.has(agentId) && waitsOn({ said: base, agentId, lead }))
  return [...head, ...tail.map((each) => each.row), ...waiting.map((agentId) => ({ kind: 'asleep' as const, agentId }))]
}

export function leadAsked({ said, lead }: { said: Said[]; lead: string }): boolean {
  return said.some((message) => message.role === 'user' ? addressedBy(message, lead).includes(lead) : authorOf(message, lead) === lead)
}

function waitsOn({ said, agentId, lead }: { said: Said[]; agentId: string; lead: string }): boolean {
  const asked = said.map((message) => message.role === 'user' && addressedBy(message, lead).includes(agentId)).lastIndexOf(true)
  const answered = said.map((message) => message.role !== 'user' && authorOf(message, lead) === agentId).lastIndexOf(true)
  return asked > answered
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
