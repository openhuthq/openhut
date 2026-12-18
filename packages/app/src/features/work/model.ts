import type { Mark } from '@/components/status-mark'
import type { Link, ProgressState, PrState } from '@openhut/common/threads/progress.ts'
import type { Thread } from '@openhut/common/threads/thread.ts'

export type Work = Thread & { progress: NonNullable<Thread['progress']> }

const WEEK = 7 * 86_400_000

export const STATES: ProgressState[] = ['needs_you', 'working', 'in_review', 'done']
export const STATE_LABEL: Record<ProgressState, string> = { needs_you: 'Needs you', working: 'Working', in_review: 'In review', done: 'Finished' }
export const STATE_POSE = { needs_you: 'waiting', working: 'working', in_review: 'thinking', done: 'done' } as const
export const STATE_MARK: Record<ProgressState, Mark> = { needs_you: 'needs', working: 'working', in_review: 'review', done: 'done' }
export const PR_WORD: Record<PrState, string> = { open: 'Open', merged: 'Merged', closed: 'Closed', gone: 'Deleted' }
const CHECKS_WORD = { passing: 'Checks passing', failing: 'Checks failing', pending: 'Checks running' } as const

export type Column = { state: ProgressState; label: string; threads: Work[] }
export type BoardFilter = { status: ProgressState[]; agent: string[] }

export function withProgress(threads: Thread[]): Work[] {
  return threads.filter((thread): thread is Work => thread.progress !== null)
}

export function boardColumns({ threads, now = Date.now() }: { threads: Work[]; now?: number }): Column[] {
  const newest = [...threads].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
  return STATES.map((state) => ({
    state, label: STATE_LABEL[state],
    threads: newest.filter((thread) => !thread.snoozedUntil && !thread.archived && thread.progress.state === state && (state !== 'done' || now - Date.parse(thread.updatedAt) < WEEK)),
  }))
}

export function readFilter(search: string): BoardFilter {
  const query = new URLSearchParams(search)
  const list = (key: string) => (query.get(key) ?? '').split(',').filter(Boolean)
  return { status: list('status').filter((state): state is ProgressState => STATES.includes(state as ProgressState)), agent: list('agent') }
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

export function filterBoard({ threads, filter, now = Date.now() }: { threads: Work[]; filter: BoardFilter; now?: number }) {
  const shown = threads.filter((thread) => !filter.agent.length || filter.agent.includes(thread.agentId))
  return boardColumns({ threads: shown, now }).filter((column) => !filter.status.length || filter.status.includes(column.state))
}

export function unmatched({ filter, columns }: { filter: BoardFilter; columns: Column[] }) {
  return (filter.status.length > 0 || filter.agent.length > 0) && columns.every((column) => !column.threads.length)
}

export function phoneGroups(columns: Column[]) {
  const shown = columns.filter((column) => column.threads.length)
  const busy = shown.some((column) => column.state !== 'done')
  return shown.map((column) => ({ column, open: column.state !== 'done' || !busy }))
}

export function linkTip(link: Link) {
  if (link.kind === 'issue') return [link.label, link.title, link.state].filter(Boolean).join(' · ')
  const state = (link.state ?? 'open') as PrState
  return state === 'open' && link.checks ? `${link.label} · Open · ${CHECKS_WORD[link.checks]}` : `${link.label} · ${PR_WORD[state] ?? link.state}`
}

export function shownLinks(links: Link[]) {
  return links.length > 3 ? { shown: links.slice(0, 2), more: links.length - 2 } : { shown: links, more: 0 }
}
