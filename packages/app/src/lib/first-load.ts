import { client } from '@/db/client'

const QUIET_MS = 250
const LATEST_MS = 4000

export function showWithoutMotion() {
  const root = document.documentElement
  let quiet: ReturnType<typeof setTimeout> | undefined
  const done = () => {
    if (!root.hasAttribute('data-loading')) return
    clearTimeout(quiet)
    clearTimeout(latest)
    stop()
    root.removeAttribute('data-loading')
    for (const each of document.getAnimations()) if (each.timeline === document.timeline && each.effect?.getComputedTiming().endTime !== Infinity) each.finish()
  }
  const latest = setTimeout(done, LATEST_MS)
  const stop = client.getQueryCache().subscribe(() => {
    clearTimeout(quiet)
    if (!client.isFetching()) quiet = setTimeout(done, QUIET_MS)
  })
  for (const press of ['pointerdown', 'keydown']) addEventListener(press, done, { once: true, capture: true })
}
