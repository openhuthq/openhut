import type { Thread } from './thread.ts'

type Line = { state: 'needs' | 'working' | 'stopped'; text: string; reason?: string }

// `carded`: the chat already shows the request that waits for you, so a line about it says nothing new.
export function workLine({ thread, step, nameOf, carded = false }: { carded?: boolean; thread: Pick<Thread, 'activeWork' | 'waiting' | 'waitingFor' | 'status' | 'progress'>; step?: string; nameOf?: (email: string) => string | undefined }): Line | undefined {
  const { progress, status } = thread
  const reason = progress?.waitingOn ?? undefined
  if (thread.waiting) return carded && !reason ? undefined : { state: 'needs', text: 'Waiting for you', reason }
  const needs: Line = { state: 'needs', text: `Waiting for ${(thread.waitingFor && nameOf?.(thread.waitingFor)) || 'an answer'}`, reason }
  if (thread.waitingFor) return needs
  if (thread.activeWork) return { state: 'working', text: step || progress?.steps.find((each) => !each.done)?.text || 'Working' }
  if (progress?.state === 'needs_you') return needs
  if (progress?.state !== 'blocked' && status !== 'failed' && status !== 'stopped') return undefined
  if (status !== 'stopped' && (reason || status === 'failed')) return { state: 'stopped', text: 'Didn’t finish', reason }
  return { state: 'stopped', text: 'Stopped', reason: reason ?? stepsDone(progress?.steps ?? []) }
}

function stepsDone(steps: { done: boolean }[]): string | undefined {
  const done = steps.filter((step) => step.done).length
  return done < steps.length ? `${done} of ${steps.length} steps done` : undefined
}
