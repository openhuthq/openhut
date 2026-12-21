import type { SourcedThread } from '@/lib/places'

export type RowStatus = 'needs' | 'working' | 'review' | 'failed' | 'stopped' | 'done' | null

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

export function sideThreads(threads: SourcedThread[]): SourcedThread[] {
  return threads.filter((thread) => thread.id !== thread.agentId)
}

export function repliedAt(thread: Pick<SourcedThread, 'ends' | 'createdAt'>): string {
  return thread.ends.reduce((last, end) => Date.parse(end.at) > Date.parse(last) ? end.at : last, thread.createdAt)
}

export function markOf({ thread, status }: Row): RowStatus {
  if (status === 'needs' || status === 'failed' || status === 'stopped' || thread.progress?.state === 'needs_you') return 'needs'
  if (thread.progress?.state === 'in_review') return 'review'
  if (status === 'working' || thread.progress?.state === 'working') return 'working'
  return status
}

type ThreadGroup = { label: 'Needs you' | 'In review' | 'Working' | 'Finished'; rows: Row[] }

export function groupsOf({ rows }: { rows: Row[] }): ThreadGroup[] {
  const sorted = ordered(rows.filter(({ thread }) => !thread.snoozedUntil))
  const groups: ThreadGroup[] = [
    { label: 'Needs you', rows: sorted.filter((row) => markOf(row) === 'needs') },
    { label: 'In review', rows: sorted.filter((row) => markOf(row) === 'review') },
    { label: 'Working', rows: sorted.filter((row) => markOf(row) === 'working') },
    { label: 'Finished', rows: sorted.filter((row) => markOf(row) !== 'needs' && markOf(row) !== 'working' && markOf(row) !== 'review') },
  ]
  return groups.filter((group) => group.rows.length > 0)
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
