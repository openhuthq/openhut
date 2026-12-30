import { WAITING } from '@openhut/common/threads/thread.ts'
import { sentAt } from '@openhut/common/threads/days.ts'

export function pendingStep({ queued, watched, status }: { queued: boolean; watched: boolean; status: string }): string | undefined {
  if (queued) return WAITING
  if (watched) return status || undefined
  return 'Thinking'
}

// A finished stream can beat the snapshot that clears activeTurn. Resuming
// from the start would replace the visible reply with its initial status.
export function shouldResume({ turn, completed, resuming, stored }: { turn: string; completed: string | null; resuming: string | null; stored: ReadonlySet<string> }): boolean {
  return turn !== completed && turn !== resuming && !stored.has(turn)
}

// Both the active stream and a partial reply retained on Stop yield to storage.
// A reply older than the first saved message belongs to a chat that was archived.
export function unsavedReply<T extends { id: string }>(reply: T | undefined, stored: ReadonlySet<string>): T | undefined {
  const [first] = stored
  const archived = !!reply && !!first && sentAt(first) > sentAt(reply.id)
  return reply && !archived && !stored.has(reply.id) ? reply : undefined
}

// A chat that is opened again reads its reply from the start. What was on screen stays until that catches up.
export function furthest<T extends { id: string; parts: unknown[] }>({ live, left, turn }: { live?: T; left?: T; turn?: string | null }): T | undefined {
  if (!left || left.id !== turn) return live
  return live && JSON.stringify(live.parts).length >= JSON.stringify(left.parts).length ? live : left
}
