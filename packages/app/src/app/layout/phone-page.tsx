import { useEffect, useRef, type ReactNode } from 'react'
import { slide } from '@/lib/media'
import { PhoneBack } from '@/lib/layout'
import { navigate } from '@/lib/router'
import { useEdgeSwipe } from '@/lib/edge'

export function PhonePage({ children }: { children: ReactNode }) {
  const page = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const root = document.documentElement
    root.dataset.pushed = ''
    return () => { delete root.dataset.pushed }
  }, [])
  const back = () => {
    if (page.current) page.current.style.pointerEvents = 'none'
    delete document.documentElement.dataset.pushed
    if (page.current) slide({ element: page.current, to: '100% 0', done: () => navigate('/') })
    else navigate('/')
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
    <div ref={page} data-slide className="rides-keyboard fixed inset-0 z-10 flex animate-[pushin_.42s_var(--ease-spring)] bg-card pt-[env(safe-area-inset-top)] pb-[calc(var(--safe-bottom)+var(--kb))] shadow-[-12px_0_32px_oklch(0%_0_0/.1)]">
      {children}
    </div>
  </PhoneBack>
}
