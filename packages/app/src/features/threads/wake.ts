import { WAITING } from '@openhut/common/threads/thread.ts'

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
