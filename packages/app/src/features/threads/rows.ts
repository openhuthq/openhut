import { isCoder, type Coder } from '@openhut/common/bots/bot.ts'
import { answerTo } from '@openhut/common/threads/activity.ts'
import { sentAt } from '@openhut/common/threads/days.ts'
import { inPlace } from '@openhut/common/threads/reply.ts'
import { workLine } from '@openhut/common/threads/destination.ts'

type Said = { id: string; role: string; parts: { type: string }[]; metadata?: unknown }
type Turn = { agentId: string; state: 'queued' | 'running' }

export type ThreadRow<T extends Said> = { kind: 'message'; message: T; live: boolean; queued?: boolean } | { kind: 'pending'; agentId: string; state: 'queued' | 'starting' }

const metaOf = (message: Said) => (message.metadata ?? {}) as { to?: unknown; agentId?: unknown; taskId?: unknown; routine?: unknown; stopped?: unknown; failed?: unknown; followUp?: unknown; read?: unknown; inputIds?: unknown; answers?: unknown; answered?: unknown; mainWork?: unknown }
export const authorOf = ({ message, lead }: { message: Said; lead: string }): string => typeof metaOf(message).agentId === 'string' ? String(metaOf(message).agentId) : lead

export function continuesReply(previous: ThreadRow<Said> | undefined, current: Said, lead: string) {
  if (previous?.kind !== 'message' || previous.message.role !== 'assistant' || current.role !== 'assistant') return false
  const before = previous.message
  const elapsed = sentAt(current.id) - sentAt(before.id)
  return elapsed >= 0 && elapsed <= 10 * 60_000 && authorOf({ message: before, lead }) === authorOf({ message: current, lead }) && coderOf([before]) === coderOf([current])
}

export function routineOf(message: Said): string | undefined {
  const { routine, taskId } = metaOf(message)
  return message.role === 'assistant' && !taskId && typeof routine === 'string' ? routine : undefined
}

export const endedTasks = (said: Said[]) => new Set(said.flatMap((message) => {
  const { taskId, stopped, failed } = metaOf(message)
  return stopped || failed ? [taskId] : []
}))

export const isSaved = (id: string) => sentAt(id) !== Infinity

export const answeredLater = (message: Said) => metaOf(message).followUp === true && metaOf(message).read === false

export function sameAsker<T extends Said>({ rows, at, senderOf }: { rows: ThreadRow<T>[]; at: number; senderOf: (message: T) => string | undefined }): boolean {
  const said = rows.slice(0, at + 1).flatMap((row) => row.kind === 'message' && row.message.role === 'user' ? [row] : [])
  const asked = said.filter((row) => !row.queued).at(-1)
  return said.every((row) => !row.queued || senderOf(row.message) === (asked && senderOf(asked.message)))
}

export function neverStarted({ message, said }: { message: Said; said: Said[] }): boolean {
  const { stopped, answers, answered } = metaOf(message)
  const asked: unknown[] = Array.isArray(answers) && answers.length ? answers : [answered]
  return stopped === true && asked.every((id) => said.some((each) => each.id === id && metaOf(each).followUp === true))
}

// A job that runs without an answer yet opens from Working on.
export function detailsBy<T extends { id: string; root?: string | null; activeWork?: boolean }>({ said, tasks, current, open }: { said: Said[]; tasks: Iterable<T>; current?: string; open: (task: T) => boolean }): Map<string, T[]> {
  const places = new Map<string, T[]>()
  for (const task of tasks) {
    if (!task.root || task.id === current) continue
    const answer = open(task) ? undefined : answerTo({ said, task })
    if (!answer && task.activeWork && !open(task)) continue
    const at = answer?.id ?? task.root
    places.set(at, [...places.get(at) ?? [], task])
  }
  return places
}

// What runs shows in the one live line at the end of the chat, never under a message.
export function hasLine({ task, ended, asking }: { task: Parameters<typeof workLine>[0]['thread'] & { id: string }; ended: Set<unknown>; asking: boolean }): boolean {
  const line = workLine({ thread: task, carded: asking })
  return !!line && line.state !== 'working' && (line.state !== 'stopped' || !!line.reason || !ended.has(task.id))
}

export function messageRef(message: Said): string {
  const ref = (message.metadata as { ref?: unknown } | undefined)?.ref
  return typeof ref === 'string' && ref ? ref : message.id
}

export function threadRows<T extends Said>({ stored, live, runId, optimistic, queued = [], lead, turns, busy }: { stored: T[]; runId?: string; live?: T; optimistic: T[]; queued?: T[]; lead: string; turns: Turn[]; busy: boolean }): ThreadRow<T>[] {
  const anchor = live?.id ?? runId
  // The bot can have read a message whose place in the reply is still on its way here.
  const inputs = live && metaOf(live).inputIds
  const heard = ({ id }: T) => !live || Array.isArray(inputs) && inputs.includes(id)
  // The answer to background work doesn't hold a new message back, so what came after it can be answered already.
  const background = !!live && !!metaOf(live).mainWork
  const later = anchor ? stored.filter((message) => message.id > anchor && (background || message.role === 'user' && !(metaOf(message).read === true && heard(message)))) : []
  // A refetch can land a frame before the effect which clears the local queue.
  const saved = new Set(stored.filter((message) => message.role === 'user').map(messageRef))
  const unsaved = (messages: T[]) => messages.filter((message) => !saved.has(messageRef(message)))
  const after = [...later.map((message) => ({ message, queued: !background })), ...unsaved(queued).map((message) => ({ message, queued: true }))].map((row) => ({ kind: 'message' as const, live: false, ...row }))
  return inPlace([...answering({ base: [...stored.filter((message) => !later.includes(message)), ...unsaved(optimistic)], live, lead, turns, busy }), ...after])
}

function answering<T extends Said>({ base, live, lead, turns, busy }: { base: T[]; live?: T; lead: string; turns: Turn[]; busy: boolean }): ThreadRow<T>[] {
  const asked = base.map((message) => message.role).lastIndexOf('user')
  const head: ThreadRow<T>[] = base.slice(0, asked + 1).map((message) => ({ kind: 'message', message, live: false }))
  const replies = base.slice(asked + 1)
  if (asked < 0) return [...head, ...replies.map((message) => ({ kind: 'message' as const, message, live: false })), ...live ? [{ kind: 'message' as const, message: live, live: true }] : []]
  const addressed = addressedBy(base[asked], lead)
  const answered = new Set(replies.map((message) => authorOf({ message, lead })))
  const working = new Set(turns.map((turn) => turn.agentId))
  const speaker = live && authorOf({ message: live, lead })
  const streamed = speaker && (!answered.has(speaker) || working.has(speaker)) ? live : undefined
  const tail: ThreadRow<T>[] = replies.map((message) => ({ kind: 'message', message, live: false }))
  if (streamed) tail.push({ kind: 'message', message: streamed, live: true })
  for (const botId of new Set([...addressed, ...working])) {
    if ((answered.has(botId) && !working.has(botId)) || (streamed && speaker === botId)) continue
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

export function leadAsked({ said, lead }: { said: Said[]; lead: string }): boolean {
  return said.some((message) => message.role === 'user' ? addressedBy(message, lead).includes(lead) : authorOf({ message, lead }) === lead)
}

function addressedBy(message: Said, lead: string): string[] {
  const to = metaOf(message).to
  return Array.isArray(to) && to.length ? to.filter((id): id is string => typeof id === 'string') : [lead]
}
