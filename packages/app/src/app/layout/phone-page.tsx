import { useEffect, useRef, type ReactNode } from 'react'
import { slide } from '@/lib/media'
import { PhoneBack } from '@/lib/layout'
import { leave, navigate } from '@/lib/router'
import { coverBelow, useEdgeSwipe } from '@/lib/edge'
import { withoutBase } from '@/lib/base'

export function PhonePage({ to = '/', children }: { to?: string; children: ReactNode }) {
  const page = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const root = document.documentElement
    root.dataset.pushed = ''
    const uncover = page.current ? coverBelow(page.current) : undefined
    return () => {
      uncover?.()
      if (!document.querySelector('[data-slide]')) delete root.dataset.pushed
    }
  }, [])
  const back = () => {
    if (page.current) page.current.style.pointerEvents = 'none'
    if (document.querySelectorAll('[data-slide]').length <= 1) delete document.documentElement.dataset.pushed
    const go = () => to === '/' && fromOtherPage() ? leave(to) : navigate(to)
    if (page.current) slide({ element: page.current, to: '100% 0', done: go })
    else go()
  }
  useEdgeSwipe({ page, onBack: back })
  return <PhoneBack value={back}>
    <div ref={page} data-slide data-moves className="rides-keyboard fixed inset-0 z-10 flex animate-[pushin_.42s_var(--ease-spring)] bg-canvas pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] pt-[env(safe-area-inset-top)] pb-[calc(var(--safe-bottom)+var(--kb))] shadow-[-12px_0_32px_oklch(0%_0_0/.1)]">
      {children}
    </div>
  </PhoneBack>
}

export function fromOtherPage(): boolean {
  const from = (history.state as { from?: unknown } | null)?.from
  const here = withoutBase(location.pathname).split('/').slice(0, 3).join('/')
  return typeof from === 'string' && from.startsWith('/agents/') && from !== here && !from.startsWith(`${here}/`)
}
