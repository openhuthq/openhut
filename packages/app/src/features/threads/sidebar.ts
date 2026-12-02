import type { SourcedThread } from '@/lib/places'

export type RowStatus = 'needs' | 'working' | 'failed' | 'stopped' | 'done' | null

export type Row = { thread: SourcedThread; status: RowStatus }

const RANK: Record<string, number> = { needs: 0, failed: 0, stopped: 0, working: 1 }

export function rowStatus({ thread, working }: { thread: Pick<SourcedThread, 'waiting' | 'status'>; working: boolean }): RowStatus {
  if (thread.waiting || thread.status === 'needs') return 'needs'
  if (working || thread.status === 'working') return 'working'
  if (thread.status === 'failed') return 'failed'
  if (thread.status === 'stopped') return 'stopped'
  return thread.status === 'done' ? 'done' : null
}

export function ordered(rows: Row[]): Row[] {
  return [...rows].sort((a, b) => (RANK[a.status ?? ''] ?? 2) - (RANK[b.status ?? ''] ?? 2) || Date.parse(b.thread.updatedAt) - Date.parse(a.thread.updatedAt))
}

export function unread(thread: Pick<SourcedThread, 'status' | 'waiting' | 'seenAt' | 'updatedAt'>): boolean {
  if (thread.waiting || thread.status === 'needs' || thread.status === 'failed' || thread.status === 'stopped' || thread.status === 'done') return true
  return !!thread.seenAt && Date.parse(thread.updatedAt) > Date.parse(thread.seenAt)
}

export function settle({ rows, keep = [], now = Date.now(), after = Infinity }: { rows: Row[]; keep?: string[]; now?: number; after?: number }): { active: Row[]; settled: Row[] } {
  const finished = (row: Row) => row.status !== 'needs' && row.status !== 'working' && row.status !== 'failed' && row.status !== 'stopped' && !row.thread.waiting
  const quiet = (row: Row) => (row.status === null && !unread(row.thread)) || now - Date.parse(row.thread.updatedAt) > after
  const calm = (row: Row) => finished(row) && quiet(row) && !keep.includes(row.thread.id)
  const sorted = ordered(rows)
  return { active: sorted.filter((row) => !calm(row)), settled: sorted.filter(calm) }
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

export function clusterSpots({ count, box }: { count: number; box: number }): { left: number; top: number; size: number }[] {
  if (count <= 1) return [{ left: 0, top: 0, size: box }]
  const lead = Math.round(box * 0.78)
  const small = Math.round(box * 0.5)
  return [{ left: 0, top: 0, size: lead }, { left: box - small, top: box - small, size: small }]
}

export function shownTitle(title: string): string {
  return title.replace(/^[\p{Extended_Pictographic}\p{So}\p{Sk}\u200d\ufe0f\u20e3\s]+/u, '') || title
}
