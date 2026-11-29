import * as z from 'zod/mini'

export const TaskState = z.enum(['todo', 'doing', 'blocked', 'review', 'done', 'canceled'])
export type TaskState = z.infer<typeof TaskState>
export const TaskPrState = z.enum(['open', 'merged', 'closed', 'gone'])
export type TaskPrState = z.infer<typeof TaskPrState>
export const TaskChecks = z.nullable(z.enum(['passing', 'failing', 'pending']))
export type TaskChecks = z.infer<typeof TaskChecks>

export const TaskPr = z.object({
  url: z.string(), repo: z.string(), number: z.number(), title: z.nullable(z.string()),
  state: TaskPrState, checks: TaskChecks, mergedAt: z.nullable(z.string()),
})
export type TaskPr = z.infer<typeof TaskPr>

const TASK = {
  id: z.string(), agentId: z.string(), title: z.string(), details: z.nullable(z.string()),
  state: TaskState, blockedOn: z.nullable(z.string()), origin: z.object({ threadId: z.nullable(z.string()), label: z.string() }), prs: z.array(TaskPr),
  createdAt: z.string(), updatedAt: z.string(), closedAt: z.nullable(z.string()),
}
export const Task = z.object(TASK)
export type Task = z.infer<typeof Task>

export const TaskActivity = z.object({
  id: z.string(), kind: z.enum(['note', 'state', 'pr']), at: z.string(),
  by: z.object({ kind: z.enum(['agent', 'user', 'github']), id: z.nullable(z.string()), name: z.string() }),
  text: z.nullable(z.string()),
  state: z.nullable(TaskState),
  pr: z.nullable(z.object({ number: z.number(), event: z.enum(['opened', 'merged', 'closed']) })),
})
export type TaskActivity = z.infer<typeof TaskActivity>

export const TaskDetail = z.object({ ...TASK, activity: z.array(TaskActivity) })
export type TaskDetail = z.infer<typeof TaskDetail>

export const TaskCardItem = z.object({ id: z.string(), title: z.string(), state: TaskState, change: z.enum(['added', 'updated', 'linked']), pr: z.nullable(z.number()) })
export type TaskCardItem = z.infer<typeof TaskCardItem>

export const STATE_LABEL: Record<TaskState, string> = { blocked: 'Needs you', review: 'In review', doing: 'In progress', todo: 'To do', done: 'Done', canceled: 'Canceled' }
export const OPEN_STATES: TaskState[] = ['blocked', 'review', 'doing', 'todo']
export const NOTE_MAX = 4000
const WEEK = 7 * 86_400_000

export type Group = { id: TaskState | 'week'; label: string; tasks: Task[] }

export function groupTasks({ tasks, now = Date.now() }: { tasks: Task[]; now?: number }): { groups: Group[]; older: Task[] } {
  const newest = [...tasks].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
  const recent = (task: Task) => task.state === 'done' && now - Date.parse(task.closedAt ?? task.updatedAt) < WEEK
  const groups: Group[] = OPEN_STATES.map((state) => ({ id: state, label: STATE_LABEL[state], tasks: newest.filter((task) => task.state === state) }))
  groups.push({ id: 'week', label: 'Done this week', tasks: newest.filter(recent) })
  return { groups: groups.filter((group) => group.tasks.length), older: newest.filter((task) => !OPEN_STATES.includes(task.state) && !recent(task)) }
}

export function openCount(tasks: Task[]) {
  return tasks.filter((task) => OPEN_STATES.includes(task.state)).length
}

export function needsYou(tasks: Task[]) {
  return tasks.filter((task) => task.state === 'blocked').length
}

export function stepOrder(tasks: Task[]) {
  const { groups } = groupTasks({ tasks })
  return groups.flatMap((group) => group.tasks.map((task) => task.id))
}

export const PR_WORD: Record<TaskPrState, string> = { open: 'Open', merged: 'Merged', closed: 'Closed', gone: 'Deleted' }
export const CHECKS_WORD = { passing: 'Checks passing', failing: 'Checks failing', pending: 'Checks running' } as const

export function prTip(pr: Pick<TaskPr, 'number' | 'state' | 'checks'>) {
  return pr.state === 'open' && pr.checks ? `#${pr.number} · Open · ${CHECKS_WORD[pr.checks]}` : `#${pr.number} · ${PR_WORD[pr.state]}`
}

export function canReopen(state: TaskState) {
  return state === 'done' || state === 'canceled'
}

export function noteText(value: string) {
  const text = value.trim()
  return text && text.length <= NOTE_MAX ? text : undefined
}

export function when(iso: string, now = Date.now()) {
  const minutes = Math.floor((now - Date.parse(iso)) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes}m ago`
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h ago`
  const days = Math.floor(minutes / (24 * 60))
  if (days === 1) return 'yesterday'
  if (days < 7) return `${days}d ago`
  return new Date(iso).toLocaleDateString('en', { month: 'short', day: 'numeric' })
}

export function activityLine(item: TaskActivity) {
  if (item.kind === 'pr' && item.pr) {
    if (item.pr.event === 'opened') return `${item.by.name} opened #${item.pr.number}`
    return `#${item.pr.number} ${item.pr.event}`
  }
  if (item.kind === 'state' && item.state) return item.state === 'review' || item.by.kind === 'github' ? `Moved to ${STATE_LABEL[item.state]}` : `${item.by.name} moved it to ${STATE_LABEL[item.state]}`
  return item.text ?? ''
}

export function cardLine(item: TaskCardItem) {
  const parts = item.change === 'added' ? ['Added a task', STATE_LABEL[item.state]] : [STATE_LABEL[item.state]]
  if (item.pr !== null) parts.push(`#${item.pr}`)
  return parts.join(' · ')
}

export function cardItems(data: unknown): TaskCardItem[] {
  return z.safeParse(z.array(TaskCardItem), data).data ?? []
}

const COLLAPSED = (agentId: string) => `openhut.tasks.collapsed.${agentId}`

export function savedCollapsed({ agentId, storage }: { agentId: string; storage: () => Pick<Storage, 'getItem'> }): string[] {
  try {
    const value: unknown = JSON.parse(storage().getItem(COLLAPSED(agentId)) ?? '[]')
    return Array.isArray(value) ? value.filter((each) => typeof each === 'string') : []
  } catch { return [] }
}

export function toggleCollapsed({ agentId, collapsed, id, storage }: { agentId: string; collapsed: string[]; id: string; storage: () => Pick<Storage, 'setItem'> }) {
  const next = collapsed.includes(id) ? collapsed.filter((each) => each !== id) : [...collapsed, id]
  try { storage().setItem(COLLAPSED(agentId), JSON.stringify(next)) } catch { return next }
  return next
}
