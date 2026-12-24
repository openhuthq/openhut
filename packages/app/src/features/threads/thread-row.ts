import type { SourcedThread } from '@/lib/places'

export type RowStatus = 'needs' | 'working' | 'review' | 'failed' | 'stopped' | 'done' | null

export type Row = { thread: SourcedThread; status: RowStatus }

export function rowStatus({ thread, working }: { thread: Pick<SourcedThread, 'waiting' | 'status'>; working: boolean }): RowStatus {
  if (thread.waiting || thread.status === 'needs') return 'needs'
  if (working || thread.status === 'working') return 'working'
  if (thread.status === 'failed') return 'failed'
  if (thread.status === 'stopped') return 'stopped'
  return thread.status === 'done' ? 'done' : null
}

export function unread(thread: Pick<SourcedThread, 'status' | 'waiting' | 'seenAt' | 'updatedAt'>): boolean {
  if (thread.waiting || thread.status === 'needs' || thread.status === 'done') return true
  if (!thread.seenAt) return thread.status === 'failed' || thread.status === 'stopped'
  return Date.parse(thread.updatedAt) > Date.parse(thread.seenAt)
}

export function markOf({ thread, status }: Row): RowStatus {
  if (status === 'needs' || status === 'failed' || status === 'stopped' || thread.progress?.state === 'needs_you') return 'needs'
  if (thread.progress?.state === 'in_review') return 'review'
  if (status === 'working' || thread.progress?.state === 'working') return 'working'
  return status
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
