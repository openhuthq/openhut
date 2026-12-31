export type Stage = 'waiting' | 'starting' | 'thinking' | 'writing'

const ORDER: Stage[] = ['waiting', 'starting', 'thinking', 'writing']

export const COMPUTER_STARTING = 'Starting computer…'

export function stageOf({ step, spoke }: { step?: string; spoke: boolean }): Stage {
  if (spoke) return 'writing'
  if (step?.startsWith('Starting') && step !== COMPUTER_STARTING) return 'starting'
  if (step && /^waiting/i.test(step)) return 'waiting'
  return 'thinking'
}

export function forward({ shown, next }: { shown: Stage | undefined; next: Stage }): Stage {
  if (!shown) return next
  return ORDER.indexOf(next) >= ORDER.indexOf(shown) ? next : shown
}

const SHOWN = new Map<string, Stage>()

export function advance({ key, next }: { key: string; next: Stage }): Stage {
  const stage = forward({ shown: SHOWN.get(key), next })
  SHOWN.set(key, stage)
  return stage
}

export function forget(key: string): void {
  SHOWN.delete(key)
}
