import { WAITING } from '@openhut/common/threads/thread.ts'

export function pendingStep({ queued, watched, status }: { queued: boolean; watched: boolean; status: string }): string | undefined {
  if (queued) return WAITING
  if (watched) return status || undefined
  return 'Thinking…'
}
