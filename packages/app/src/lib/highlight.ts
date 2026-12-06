const HOLD_MS = 2400
let current: string | null = null
const listeners = new Set<() => void>()

export function highlight(agentId: string): void {
  current = agentId
  listeners.forEach((listener) => listener())
  setTimeout(() => {
    if (current !== agentId) return
    current = null
    listeners.forEach((listener) => listener())
  }, HOLD_MS)
}
