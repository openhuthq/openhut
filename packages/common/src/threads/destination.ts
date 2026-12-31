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

type Said = { role: string; parts: { type: string }[]; metadata?: unknown }
export type Told = Map<unknown, 'ended' | 'why'>

// What a job's replies say of how it stands: that it ended, or also why, as an answer about it does, and the row of a run in one.
export const toldTasks = (said: Said[]): Told => said.reduce<Told>((told, { role, parts, metadata }) => {
  const { taskId, mainWork, stopped, failed } = (metadata ?? {}) as { taskId?: unknown; mainWork?: unknown; stopped?: unknown; failed?: unknown }
  if (role !== 'assistant' || !taskId) return told
  const why = !!mainWork || parts.some(({ type }) => type === 'data-runs')
  if (why) told.set(taskId, 'why')
  else if (stopped || failed) told.set(taskId, 'ended')
  else if (told.get(taskId) === 'why') told.delete(taskId)
  return told
}, new Map())

// A job's line under the message that asked for it, unless the chat already says the same.
export function heldLine({ task, told, ...as }: { task: Parameters<typeof workLine>[0]['thread'] & { id: string }; told: Told } & Omit<Parameters<typeof workLine>[0], 'thread'>): Line | undefined {
  const line = workLine({ thread: task, ...as })
  const known = told.get(task.id)
  if (!line || line.state === 'working' || known === 'why' || (known && line.state === 'stopped' && !line.reason)) return undefined
  return line
}

function stepsDone(steps: { done: boolean }[]): string | undefined {
  const done = steps.filter((step) => step.done).length
  return done < steps.length ? `${done} of ${steps.length} steps done` : undefined
}
