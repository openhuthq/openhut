import { useEffect, useRef, type ReactNode } from 'react'
import { slide } from '@/lib/media'
import { PhoneBack } from '@/lib/layout'
import { leave, navigate } from '@/lib/router'
import { useEdgeSwipe } from '@/lib/edge'
import { cn } from '@/lib/utils'
import { withoutBase } from '@/lib/base'

export function PhonePage({ to = '/', grouped = false, children }: { to?: string; grouped?: boolean; children: ReactNode }) {
  const page = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const root = document.documentElement
    root.dataset.pushed = ''
    return () => { if (!document.querySelector('[data-slide]')) delete root.dataset.pushed }
  }, [])
  const back = () => {
    if (page.current) page.current.style.pointerEvents = 'none'
    if (document.querySelectorAll('[data-slide]').length <= 1) delete document.documentElement.dataset.pushed
    const go = () => to === '/' && !fromOtherPage() ? navigate(to) : leave(to)
    if (page.current) slide({ element: page.current, to: '100% 0', done: go })
    else go()
  }
  useEdgeSwipe({ page, onBack: back, onDrag: (share) => {
    const root = document.documentElement
    if (share === null) {
      delete root.dataset.dragging
      root.style.removeProperty('--drag')
      return
    }
    root.dataset.dragging = ''
    root.style.setProperty('--drag', String(share))
  } })
  return <PhoneBack value={back}>
    <div ref={page} data-slide className={cn('rides-keyboard fixed inset-0 z-10 flex animate-[pushin_.42s_var(--ease-spring)] bg-canvas', grouped && 'bg-sidebar', ' pt-[env(safe-area-inset-top)] pb-[calc(var(--safe-bottom)+var(--kb))] shadow-[-12px_0_32px_oklch(0%_0_0/.1)]')}>
      {children}
    </div>
  </PhoneBack>
}

export function fromOtherPage(): boolean {
  const from = (history.state as { from?: unknown } | null)?.from
  const here = withoutBase(location.pathname).split('/').slice(0, 3).join('/')
  return typeof from === 'string' && from.startsWith('/agents/') && from !== here && !from.startsWith(`${here}/`)
}
