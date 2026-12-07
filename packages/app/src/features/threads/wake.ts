import { WAITING } from '@openhut/common/threads/thread.ts'

export const WAKING_UP = 'Waking up, then I’ll answer'

export function pendingStep({ queued, watched, status, waking, name }: { queued: boolean; watched: boolean; status: string; waking: boolean; name: string }): string | undefined {
  if (queued) return WAITING
  if (watched) return status || undefined
  return waking ? WAKING_UP : `Starting ${name}…`
}
