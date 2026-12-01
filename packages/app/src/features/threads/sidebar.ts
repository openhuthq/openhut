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

export function shown({ rows, limit = SHOWN, open }: { rows: Row[]; limit?: number; open?: string }): { rows: Row[]; more: number } {
  const picked = ordered(rows).filter((row, index) => index < limit || row.status === 'needs' || row.thread.id === open)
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

export function clusterSpots({ count, box, small, pair }: { count: number; box: number; small: number; pair: number }): { left: number; top: number; size: number }[] {
  if (count <= 1) return [{ left: 0, top: 0, size: box }]
  if (count === 2) return [{ left: 0, top: 0, size: pair }, { left: box - pair, top: box - pair, size: pair }]
  const far = box - small
  if (count === 3) return [{ left: 0, top: 0, size: small }, { left: far, top: 0, size: small }, { left: far / 2, top: far, size: small }]
  return [{ left: 0, top: 0, size: small }, { left: far, top: 0, size: small }, { left: 0, top: far, size: small }]
}

export function shownTitle(title: string): string {
  return title.replace(/^[\p{Extended_Pictographic}\p{So}\p{Sk}\u200d\ufe0f\u20e3\s]+/u, '') || title
}
