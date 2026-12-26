import { CODER_LOOK } from '../bots/coder.ts'
import type { Delegation, StartedRun } from './delegation.ts'

const STATE = { needs: 'Waiting for input', blocked: 'Paused', working: 'Working', review: 'In review', done: 'Done' }

export function runSummary(run: StartedRun, live?: Delegation) {
  const coder = run.coder
  const name = CODER_LOOK[coder].name
  const title = live?.title || run.title
  const state = live?.state
  const status = state && STATE[state]
  const steps = live?.steps
  const now = state === 'done' ? undefined : steps?.now ?? undefined
  const progress = steps && steps.total > 0 && state !== 'done' ? {
    label: `${steps.done}/${steps.total}`,
    percent: Math.min(100, Math.max(0, steps.done / steps.total * 100)),
  } : undefined
  const label = [name, title, status, now, progress?.label].filter(Boolean).join(', ')
  return { coder, name, title, state, status, now, progress, label }
}
