import { client } from '@/db/client'
import { asks } from '@/db/asks'
import { threadQuery } from '@/db/threads'
import { routeOf } from '@/app/routes'
import { withoutBase } from '@/lib/base'

function loadChat(path: string) {
  const route = routeOf(withoutBase(path))
  if (route.page !== 'bot') return
  void client.prefetchQuery(threadQuery({ botId: route.botId, threadId: route.threadId ?? route.botId }))
  void asks.load(route.botId)
}

export function loadBeforeClick() {
  loadChat(location.pathname)
  const load = ({ target }: Event) => {
    const link = target instanceof Element && target.closest('a[href]')
    if (link instanceof HTMLAnchorElement && link.origin === location.origin) loadChat(link.pathname)
  }
  for (const event of ['pointerover', 'pointerdown', 'focusin']) addEventListener(event, load, { passive: true })
}
