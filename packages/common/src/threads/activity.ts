import { replyText } from './reply.ts'
import { isCoder, type Coder } from '../bots/coder.ts'
import type { LiveBotBoard } from '../live.ts'
import type { StartedRun } from './delegation.ts'
import type { ChatMessage, Thread } from './thread.ts'

// A run can be referenced again on every follow-up. Keep one timeline per execution.
export function activityRuns(messages: ChatMessage[], saved: StartedRun[] = []) {
  const runs = new Map<string, StartedRun>()
  for (const message of messages) {
    if (message.role !== 'assistant') continue
    for (const part of message.parts) {
      if (part.type !== 'data-runs' || !Array.isArray(part.data)) continue
      for (const run of part.data) {
        if (typeof run?.id === 'string' && isCoder(run.coder) && typeof run.title === 'string') runs.set(run.id, run)
      }
    }
  }
  for (const run of saved) if (!runs.has(run.id)) runs.set(run.id, run)
  return [...runs.values()]
}

export function executionError(error: string) {
  return error.startsWith("Didn't start:") ? 'The workspace didn’t start.' : error
}

export function executionSteps(thread: Pick<Thread, 'title' | 'progress'>) {
  return thread.progress?.steps.filter(step => !step.done || step.text !== thread.title) ?? []
}

type Task = { waiting?: boolean } & Pick<Thread, 'id' | 'agentId' | 'title' | 'activeWork' | 'turns' | 'progress' | 'archived'>

export function mainTask(board: LiveBotBoard | undefined) {
  return board?.threads.find(t => t.id === board.id && t.agent.state !== 'idle')?.taskId
}

// Execution and attention are independent. Multiple executors serving one
// request have one task ID. Typing, unread messages and open PRs are not work.
export function botActivity(bot: string, board: LiveBotBoard | undefined, threads: Task[]) {
  const tasks = threads.filter(t => t.agentId === bot && !t.archived)
  const starts: string[] = []
  const active = new Map<string, string | undefined>()
  for (const t of board?.threads ?? []) {
    if (t.agent.state === 'idle') continue
    const id = t.taskId ?? t.id
    const start = t.startedAt ?? tasks.find(task => task.id === t.id)?.turns.find(turn => turn.state === 'running')?.startedAt
    if (start) starts.push(start)
    active.set(id, t.agent.step || active.get(id))
  }
  if (!board) for (const t of tasks) {
    if (t.activeWork || t.turns.some(turn => turn.state === 'running')) active.set(t.id, undefined)
  }
  const items = [...active].map(([id, current]) => {
    const task = tasks.find(t => t.id === id)
    const step = task?.progress?.steps?.find(s => !s.done)?.text
    return { id, title: id === bot ? 'Main chat' : task?.title || 'Background task', detail: current || step || 'Working' }
  })
  const count = items.length
  const label = count > 1 ? `Working · ${count} tasks` : items[0]?.detail
  return { label, count, items, startedAt: starts.sort()[0] }
}

// Leave tables in the expanded history. A clipped Markdown header is unreadable
// in a two-line summary. Prefer the last completed step for a settled decision.
export function activityPreview(task: Pick<Thread, 'progress' | 'preview' | 'firstReply' | 'lastReplyAt'>) {
  const plan = task.progress
  const last = plan?.steps?.at(-1)
  if (plan?.state === 'done' && last?.done && plan.at && (!task.lastReplyAt || plan.at > task.lastReplyAt)) return last.text
  const preview = task.preview || task.firstReply?.preview
  if (!preview || !/\|\s*:?---+:?\s*\|/.test(preview)) return preview
  return preview.slice(0, preview.indexOf('|')).trim() || 'View table'
}

export type SlackDraft = { id: string; text: string; channel: string; root: string; name: string }
export type ActivityRun = { id: string; title: string; coder: Coder; status: string | null; steps: { text: string; done: boolean }[] }
export type HistoryPage = { answer?: string; runs?: ActivityRun[]; draft?: SlackDraft; entries: { id: string; author: string; text: string; at: string }[]; before?: string }

// A task can have a plan before it has a reply. Its activity belongs to the
// task itself, independent of the messages each client chooses to display.
export function taskDetail(thread: Pick<Thread, 'progress' | 'replies' | 'source'> & { messages: ChatMessage[] }, page?: { runs?: StartedRun[]; answer?: string }) {
  const runs = activityRuns(thread.messages, page?.runs)
  const progress = thread.progress
  const answer = !runs.length && !thread.replies ? page?.answer : undefined
  const request = thread.source === 'app' && !runs.length && !thread.replies && thread.messages[0]?.role === 'user'
    ? replyText(thread.messages[0].parts).trim() : undefined
  return { runs, progress, request, answer }
}

export function historyPath(id: string, before?: string) {
  return '/api/threads/' + encodeURIComponent(id) + '/history' + (before ? '?before=' + encodeURIComponent(before) : '')
}

// Only combine the same failure for the same bot. Keep questions and tasks
// without a known reason independent.
export function blockedGroups<T extends Pick<Thread, 'agentId' | 'id' | 'progress'>>(tasks: T[]): T[][] {
  const groups = new Map<string, T[]>()
  for (const task of tasks) {
    if (task.progress?.state !== 'blocked') continue
    const key = JSON.stringify([task.agentId, task.progress.waitingOn || task.id])
    const group = groups.get(key)
    if (group) group.push(task)
    else groups.set(key, [task])
  }
  return [...groups.values()]
}

// A chat can arrive before the live lists. Never render a detached prompt in that gap.
export function tasksByRoot<T extends { root?: string | null }>(snapshot?: T[], open?: T[], settled?: T[]) {
  const tasks = new Map<string, T>()
  for (const list of [snapshot, settled, open]) {
    for (const task of list ?? []) if (task.root) tasks.set(task.root, task)
  }
  return tasks
}
