// Steel has one CDP endpoint. Wait briefly for a previous release, but never
// leave a bot (or a deletion waiting on it) queued behind a person's open tab.
export function steelSlot(waitMs = 5_000) {
  let busy = false
  const waiters = new Set<() => void>()
  return {
    async acquire(): Promise<void> {
      if (!busy) {
        busy = true
        return
      }
      await new Promise<void>((resolve, reject) => {
        const ready = () => { clearTimeout(timer); resolve() }
        const timer = setTimeout(() => {
          waiters.delete(ready)
          reject(new Error('Another bot is using this browser. Try again in a minute.'))
        }, waitMs)
        waiters.add(ready)
      })
    },
    release() {
      const next = waiters.values().next().value
      if (!next) busy = false
      else {
        waiters.delete(next)
        next()
      }
    },
  }
}
