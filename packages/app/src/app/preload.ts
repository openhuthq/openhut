import { client } from '@/db/client'
import { asks } from '@/db/asks'
import { threadQuery } from '@/db/threads'
import { routeOf } from '@/app/routes'
import { withoutBase } from '@/lib/base'

export function loadBeforeClick() {
  const load = ({ target }: Event) => {
    const link = target instanceof Element && target.closest('a[href]')
    if (!(link instanceof HTMLAnchorElement) || link.origin !== location.origin) return
    const route = routeOf(withoutBase(link.pathname))
    if (route.page !== 'bot') return
    void client.prefetchQuery(threadQuery({ botId: route.botId, threadId: route.threadId ?? route.botId }))
    void asks.load(route.botId)
  }
  for (const event of ['pointerover', 'pointerdown', 'focusin']) addEventListener(event, load, { passive: true })
}
