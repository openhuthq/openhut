import type { Query, QueryClient } from '@tanstack/react-query'

const QUIET_MS = 16
const LONGEST_MS = 3000

// A query with `meta: { unseen: true }` draws nothing, so nothing waits for it.
const first = (query: Query) => query.state.status === 'pending' && !query.meta?.unseen
const starting = (query: Query) => first(query) && !('enabled' in query.options && query.options.enabled === false)

export function onceLoaded({ client, images, done }: { client: QueryClient; images: () => HTMLImageElement[]; done: () => void }): () => void {
  const waiting = () => images().filter((image) => !image.complete)
  if (!client.getQueryCache().findAll({ predicate: starting }).length && !waiting().length) {
    done()
    return () => undefined
  }
  let quiet: ReturnType<typeof setTimeout> | undefined
  const stop = () => {
    clearTimeout(quiet)
    clearTimeout(longest)
    unsubscribe()
  }
  const finish = () => {
    stop()
    done()
  }
  const check = () => {
    clearTimeout(quiet)
    if (client.isFetching({ predicate: first })) return
    quiet = setTimeout(() => {
      const [image] = waiting()
      if (!image) return finish()
      image.addEventListener('load', check, { once: true })
      image.addEventListener('error', check, { once: true })
    }, QUIET_MS)
  }
  const longest = setTimeout(finish, LONGEST_MS)
  const unsubscribe = client.getQueryCache().subscribe(({ query }) => { if (!query.meta?.unseen) check() })
  check()
  return stop
}
