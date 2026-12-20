import { useEffect, useRef, type ReactNode } from 'react'
import { cancelSlide, slide } from '@/lib/media'
import { PhoneBack } from '@/lib/layout'
import { leave, navigate } from '@/lib/router'
import { coverBelow, useEdgeSwipe } from '@/lib/edge'
import { hasParentEntry } from '../routes'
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
  const nested = to !== '/'
  useEffect(() => {
    const element = page.current
    if (!element) return
    const parent = element.previousElementSibling
    return () => {
      cancelSlide(element)
      if (nested) requestAnimationFrame(() => {
        if (parent?.isConnected && document.activeElement === document.body) {
          const target = parent.querySelector<HTMLElement>('button[aria-label="Threads"]') ?? parent.querySelector<HTMLElement>('[data-phone-nav]')
          target?.focus({ preventScroll: true })
        }
      })
    }
  }, [nested])
  const back = () => {
    const element = page.current
    const go = () => {
      if (!nested) return fromOtherPage() ? leave(to) : navigate(to)
      if (!hasParentEntry(history.state?.from, to)) return navigate(to, true)
      history.back()
    }
    if (!element) return go()
    if (element.style.pointerEvents === 'none') return
    element.style.pointerEvents = 'none'
    if (nested) delete element.dataset.push
    else delete document.documentElement.dataset.pushed
    slide({ element, to: '100% 0', done: go, onCancel: () => {
      element.style.pointerEvents = ''
      if (nested) element.dataset.push = ''
      else document.documentElement.dataset.pushed = ''
    } })
  }
  useEdgeSwipe({ page, onBack: back })
  return <PhoneBack value={back}>
    <div ref={page} data-slide data-moves data-push={nested || undefined} className={nested
      ? 'absolute inset-0 z-10 flex animate-[pushin_.42s_var(--ease-spring)] bg-canvas'
      : 'rides-keyboard fixed inset-0 z-10 flex animate-[pushin_.42s_var(--ease-spring)] bg-canvas pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] pt-[env(safe-area-inset-top)] pb-[calc(var(--safe-bottom)+var(--kb))] shadow-[-12px_0_32px_oklch(0%_0_0/.1)]'}>
      {children}
    </div>
  </PhoneBack>
}

export function fromOtherPage(): boolean {
  const from = (history.state as { from?: unknown } | null)?.from
  const here = withoutBase(location.pathname).split('/').slice(0, 3).join('/')
  return typeof from === 'string' && from.startsWith('/bots/') && from !== here && !from.startsWith(`${here}/`)
}
