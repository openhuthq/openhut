import type { SourcedThread } from '@/lib/places'

export type RowStatus = 'needs' | 'working' | 'done' | null

export type Row = { thread: SourcedThread; status: RowStatus }

export const SHOWN = 8

const RANK: Record<string, number> = { needs: 0, working: 1 }

export function rowStatus({ thread, working }: { thread: Pick<SourcedThread, 'waiting' | 'status'>; working: boolean }): RowStatus {
  if (thread.waiting || thread.status === 'needs') return 'needs'
  if (working || thread.status === 'working') return 'working'
  return thread.status === 'done' ? 'done' : null
}

export function ordered(rows: Row[]): Row[] {
  return [...rows].sort((a, b) => (RANK[a.status ?? ''] ?? 2) - (RANK[b.status ?? ''] ?? 2) || Date.parse(b.thread.updatedAt) - Date.parse(a.thread.updatedAt))
}

export function shown({ rows, limit = SHOWN }: { rows: Row[]; limit?: number }): { rows: Row[]; more: number } {
  const picked = ordered(rows).filter((row, index) => index < limit || row.status === 'needs')
  return { rows: picked, more: rows.length - picked.length }
}

export function sideThreads(threads: SourcedThread[]): SourcedThread[] {
  return threads.filter((thread) => thread.id !== thread.agentId)
}

export function needsCount(rows: Row[]): number {
  return rows.filter((row) => row.status === 'needs').length
}

export function groupsOf({ rows, now = new Date() }: { rows: Row[]; now?: Date }): { label: string; rows: Row[] }[] {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const sorted = ordered(rows)
  const needs = sorted.filter((row) => row.status === 'needs')
  const rest = sorted.filter((row) => row.status !== 'needs')
  return [
    { label: 'Needs you', rows: needs },
    { label: 'Today', rows: rest.filter((row) => Date.parse(row.thread.updatedAt) >= midnight) },
    { label: 'Earlier', rows: rest.filter((row) => Date.parse(row.thread.updatedAt) < midnight) },
  ].filter((group) => group.rows.length > 0)
}
