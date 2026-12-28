import type { SourcedThread } from '@/lib/places'

export function unread(thread: Pick<SourcedThread, 'status' | 'waiting' | 'seenAt' | 'updatedAt'>): boolean {
  if (thread.waiting || thread.status === 'needs' || thread.status === 'done') return true
  if (!thread.seenAt) return thread.status === 'failed' || thread.status === 'stopped'
  return Date.parse(thread.updatedAt) > Date.parse(thread.seenAt)
}

export function shownTitle(title: string): string {
  return title.replace(/^[\p{Extended_Pictographic}\p{So}\p{Sk}\u200d\ufe0f\u20e3\s]+/u, '') || title
}
