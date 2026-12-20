const HOLD_MS = 2400
let current: string | null = null
const listeners = new Set<() => void>()

export function highlight(botId: string): void {
  current = botId
  listeners.forEach((listener) => listener())
  setTimeout(() => {
    if (current !== botId) return
    current = null
    listeners.forEach((listener) => listener())
  }, HOLD_MS)
}
