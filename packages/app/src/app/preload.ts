import { client } from '@/db/client'
import { asks } from '@/db/asks'
import { botQuery } from '@/db/bots'
import { knownApp } from '@/db/team-apps'
import { threadQuery } from '@/db/threads'
import { artifactQuery } from '@/features/artifacts'
import { routeOf } from '@/app/routes'
import { withoutBase } from '@/lib/base'

async function loadPage(path: string): Promise<void> {
  const route = routeOf(withoutBase(path))
  const artifact = route.page === 'apps' && route.appId && knownApp(route.appId)?.artifact
  if (artifact) return client.prefetchQuery({ ...artifactQuery(artifact), staleTime: 15_000 })
  if (route.page !== 'bot') return
  void client.prefetchQuery(botQuery(route.botId))
  void asks.load(route.botId)
  return client.prefetchQuery(threadQuery({ botId: route.botId, threadId: route.threadId ?? route.botId }))
}

// A chat's first open waits for its messages, so the ones at the top of the list load once the page is quiet, one by one.
export function loadWhenQuiet(paths: string[]): () => void {
  const quiet = new AbortController()
  // The phone app has its own chats and shows only one page of this one.
  if ('ReactNativeWebView' in window) return () => {}
  setTimeout(async () => { for (const path of paths) if (!quiet.signal.aborted) await loadPage(path) }, QUIET_MS)
  return () => quiet.abort()
}

const QUIET_MS = 1500

export function loadBeforeClick() {
  void loadPage(location.pathname)
  const load = ({ target }: Event) => {
    const link = target instanceof Element && target.closest('a[href]')
    if (link instanceof HTMLAnchorElement && link.origin === location.origin) void loadPage(link.pathname)
  }
  for (const event of ['pointerover', 'pointerdown', 'focusin']) addEventListener(event, load, { passive: true })
}
