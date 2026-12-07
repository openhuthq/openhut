import { WAITING } from '@openhut/common/threads/thread.ts'

export const WAKING_UP = 'Waking up, then I’ll answer'

export function pendingStep({ queued, watched, status, waking, name }: { queued: boolean; watched: boolean; status: string; waking: boolean; name: string }): string | undefined {
  if (queued) return WAITING
  if (watched) return status || undefined
  return waking ? WAKING_UP : `Starting ${name}…`
}

export function wakeTimer() {
  const since = new Map<string, number>()
  const took = new Map<string, number>()
  return {
    pending({ agentId, waking, at }: { agentId: string; waking: boolean; at: number }) {
      took.delete(agentId)
      if (waking && !since.has(agentId)) since.set(agentId, at)
    },
    replied({ agentId, at }: { agentId: string; at: number }) {
      const start = since.get(agentId)
      if (start === undefined) return
      since.delete(agentId)
      took.set(agentId, Math.max(1, Math.round((at - start) / 1000)))
    },
    took: (agentId: string): number | undefined => took.get(agentId),
  }
}
