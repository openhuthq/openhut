import * as z from 'zod/mini'
import type { Agent } from '@openhut/common/agents/agent.ts'
import { dayOf, timeOf } from '../../lib/when.ts'
import { TaskCardItem, type Task, type TaskActivity, type TaskIssue, type TaskPr, type TaskPrState, type TaskState } from '@openhut/common/tasks.ts'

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

export const BOARD_STATES: TaskState[] = ['blocked', 'todo', 'doing', 'review', 'done']
export const BOARD_LABEL: Partial<Record<TaskState, string>> = { blocked: 'Needs you', todo: 'To do', doing: 'Working on it', review: 'In review', done: 'Done' }

export type Column = { state: TaskState; label: string; tasks: Task[] }

export function boardColumns({ tasks, now = Date.now() }: { tasks: Task[]; now?: number }): Column[] {
  const newest = [...tasks].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
  const columns = BOARD_STATES.map((state) => ({
    state, label: BOARD_LABEL[state] ?? STATE_LABEL[state],
    tasks: newest.filter((task) => task.state === state && (state !== 'done' || now - Date.parse(task.closedAt ?? task.updatedAt) < WEEK)),
  }))
  // Empty columns don't show, except Needs you: people must never miss it.
  return columns.filter((column) => column.tasks.length || column.state === 'blocked')
}

export type BoardFilter = { status: TaskState[]; agent: string[] }

export function readFilter(search: string): BoardFilter {
  const query = new URLSearchParams(search)
  const list = (key: string) => (query.get(key) ?? '').split(',').filter(Boolean)
  return { status: list('status').filter((state): state is TaskState => BOARD_STATES.includes(state as TaskState)), agent: list('agent') }
}

export function filterSearch(filter: BoardFilter) {
  const query = new URLSearchParams()
  if (filter.status.length) query.set('status', filter.status.join(','))
  if (filter.agent.length) query.set('agent', filter.agent.join(','))
  const text = query.toString().replaceAll('%2C', ',')
  return text ? `?${text}` : ''
}

export function toggled<T>({ list, value }: { list: T[]; value: T }) {
  return list.includes(value) ? list.filter((each) => each !== value) : [...list, value]
}

export function filterBoard({ tasks, filter, now = Date.now() }: { tasks: Task[]; filter: BoardFilter; now?: number }) {
  const shown = tasks.filter((task) => !filter.agent.length || filter.agent.includes(task.agentId))
  return boardColumns({ tasks: shown, now }).filter((column) => !filter.status.length || filter.status.includes(column.state))
}

export function openCount(tasks: Task[]) {
  return tasks.filter((task) => OPEN_STATES.includes(task.state)).length
}

export function needsYou(tasks: Task[]) {
  return tasks.filter((task) => task.state === 'blocked').length
}

export function stepOrder(tasks: Task[]) {
  const { groups, older } = groupTasks({ tasks })
  return [...groups.flatMap((group) => group.tasks), ...older].map((task) => task.id)
}

export const PR_WORD: Record<TaskPrState, string> = { open: 'Open', merged: 'Merged', closed: 'Closed', gone: 'Deleted' }
export const CHECKS_WORD = { passing: 'Checks passing', failing: 'Checks failing', pending: 'Checks running' } as const

export function prTip(pr: Pick<TaskPr, 'number' | 'state' | 'checks'>) {
  return pr.state === 'open' && pr.checks ? `#${pr.number} · Open · ${CHECKS_WORD[pr.checks]}` : `#${pr.number} · ${PR_WORD[pr.state]}`
}

export function issueTip(issue: Pick<TaskIssue, 'key' | 'title' | 'state'>) {
  return [issue.key, issue.title, issue.state].filter(Boolean).join(' · ')
}

export function canReopen(state: TaskState) {
  return state === 'done' || state === 'canceled'
}

export function noteText(value: string) {
  const text = value.trim()
  return text && text.length <= NOTE_MAX ? text : undefined
}

export function when(iso: string, now = Date.now()) {
  const at = new Date(iso)
  const day = dayOf({ at, now: new Date(now) })
  if (day === 'Today' || day === 'Yesterday') return `${day.toLowerCase()} at ${timeOf(at)}`
  if (at.getFullYear() === new Date(now).getFullYear()) return `${day} at ${timeOf(at)}`
  return `${at.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} at ${timeOf(at)}`
}

export function exactly(iso: string) {
  return new Date(iso).toLocaleString('en-US', { dateStyle: 'full', timeStyle: 'medium', hour12: false })
}

export function activityLine(item: TaskActivity) {
  if (item.kind === 'pr' && item.pr) {
    if (item.pr.event === 'opened') return `${item.by.name} opened #${item.pr.number}`
    return `#${item.pr.number} ${item.pr.event}`
  }
  if (item.kind === 'issue' && item.text) return `${item.by.name} linked ${item.text}`
  if (item.kind === 'state' && item.state && item.by.kind === 'github' && item.text && item.state !== 'blocked') return item.text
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

export type TasksView = { popup: boolean; task: string | null }
export type TasksMove = { type: 'icon' } | { type: 'open'; id: string } | { type: 'crumb' } | { type: 'closePopup' } | { type: 'closeTask' }

export function moveTasks({ view, move }: { view: TasksView; move: TasksMove }): TasksView {
  if (move.type === 'icon') return { ...view, popup: !view.popup }
  if (move.type === 'open') return { popup: false, task: move.id }
  if (move.type === 'crumb') return { popup: true, task: null }
  if (move.type === 'closePopup') return { ...view, popup: false }
  return { ...view, task: null }
}

export type Teammate = Pick<Agent, 'id' | 'name' | 'instructions' | 'face'>

export function teammateOf({ task, agents }: { task: Pick<Task, 'agentId' | 'agentName'>; agents: Map<string, Agent> }): Teammate {
  return agents.get(task.agentId) ?? { id: task.agentId, name: task.agentName, instructions: '', face: null }
}
