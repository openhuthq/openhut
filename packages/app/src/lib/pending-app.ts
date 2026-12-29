const KEY = 'openhut.pending-app'
const KEEP_MS = 10 * 60_000
const RESUMED = '#signed-in'

export const pendingApp = {
  save(): boolean {
    if (location.hash === RESUMED) return false
    try {
      localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), path: `${location.pathname}${location.search}` }))
      return true
    } catch {
      return false
    }
  },

  arrived() {
    if (location.hash === RESUMED) history.replaceState(history.state, '', location.pathname + location.search)
  },

  take(): string | undefined {
    try {
      const { at, path } = JSON.parse(localStorage.getItem(KEY) ?? '{}') as { at?: unknown; path?: unknown }
      localStorage.removeItem(KEY)
      if (typeof at !== 'number' || typeof path !== 'string' || Date.now() - at > KEEP_MS || !/^\/(?![/\\])/.test(path)) return undefined
      return `${path}${RESUMED}`
    } catch {
      return undefined
    }
  },
}
