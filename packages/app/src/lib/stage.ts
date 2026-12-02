export type Stage = 'waiting' | 'starting' | 'thinking' | 'writing'

const ORDER: Stage[] = ['waiting', 'starting', 'thinking', 'writing']

export function stageOf({ step, spoke }: { step?: string; spoke: boolean }): Stage {
  if (spoke) return 'writing'
  if (step?.startsWith('Starting')) return 'starting'
  if (step && /^waiting/i.test(step)) return 'waiting'
  return 'thinking'
}

export function forward({ shown, next }: { shown: Stage | undefined; next: Stage }): Stage {
  if (!shown) return next
  return ORDER.indexOf(next) >= ORDER.indexOf(shown) ? next : shown
}
