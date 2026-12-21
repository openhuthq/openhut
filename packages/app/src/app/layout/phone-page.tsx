import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { cancelSlide, slide } from '@/lib/media'
import { clearNavUnder, enterNav, setNavRest } from '@/lib/nav-spring'
import { PhoneBack } from '@/lib/layout'
import { leave, navigate } from '@/lib/router'
import { coverBelow, useEdgeSwipe } from '@/lib/edge'
import { hasParentEntry } from '../routes'
import { withoutBase } from '@/lib/base'

const useSyncEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect

export function PhonePage({ to = '/', nested = to !== '/', enter = false, onBack, children }: { to?: string; nested?: boolean; enter?: boolean; onBack?: () => void; children: ReactNode }) {
  const page = useRef<HTMLDivElement>(null)
  useSyncEffect(() => {
    const element = page.current
    if (!element) return
    const uncover = coverBelow(element)
    if (nested || enter) enterNav(element)
    else setNavRest(element)
    return () => {
      uncover()
      clearNavUnder(element)
    }
  }, [nested, enter])
  // The thread owns entry motion. Its bot can mount in the same commit or before data arrives.
  useEffect(() => {
    const element = page.current
    if (!element) return
    const prev = element.previousElementSibling
    const parent = prev?.hasAttribute('data-nav-scrim') ? prev.previousElementSibling : prev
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
  const back = (velocity = 0) => {
    const element = page.current
    const go = () => {
      if (onBack) return onBack()
      if (!nested) {
        if (to !== '/' && hasParentEntry(history.state?.from, to)) return history.back()
        return fromOtherPage() ? leave(to) : navigate(to)
      }
      if (!hasParentEntry(history.state?.from, to)) return navigate(to, true)
      history.back()
    }
    if (!element) return go()
    if (element.style.pointerEvents === 'none') return
    element.style.pointerEvents = 'none'
    slide({ element, to: '100% 0', velocity, done: go, onCancel: () => {
      element.style.pointerEvents = ''
    } })
  }
  useEdgeSwipe({ page, onBack: back })
  const frameClass = nested
    ? 'absolute inset-0 z-10 flex motion-safe:animate-thread-entry bg-canvas shadow-[-8px_0_24px_oklch(0%_0_0/.08)] dark:shadow-[-8px_0_28px_oklch(0%_0_0/.35)]'
    : 'rides-keyboard fixed inset-0 z-10 flex bg-canvas pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] pt-[env(safe-area-inset-top)] pb-[calc(var(--safe-bottom)+var(--kb))] shadow-[-8px_0_24px_oklch(0%_0_0/.08)] dark:shadow-[-8px_0_28px_oklch(0%_0_0/.35)]'
  return <PhoneBack value={() => back(0)}>
    <div data-nav-scrim aria-hidden className={nested
      ? 'pointer-events-none absolute inset-0 z-10 bg-black opacity-0'
      : 'pointer-events-none fixed inset-0 z-10 bg-black opacity-0'} />
    <div ref={page} data-slide data-moves data-push={nested || undefined} className={frameClass}>
      {children}
    </div>
  </PhoneBack>
}

const LAST_CHAT_KEY = 'openhut.phone.lastChat'

export function rememberPhoneChat(path: string) {
  try {
    if (path.startsWith('/bots/')) sessionStorage.setItem(LAST_CHAT_KEY, path)
  } catch {}
}

export function lastPhoneChat(): string | undefined {
  try { return sessionStorage.getItem(LAST_CHAT_KEY) ?? undefined } catch { return undefined }
}

export function fromOtherPage(): boolean {
  const from = (history.state as { from?: unknown } | null)?.from
  const here = withoutBase(location.pathname).split('/').slice(0, 3).join('/')
  if (typeof from !== 'string') return false
  if (from === '/work' || from.startsWith('/work?') || from === '/inbox') return true
  return from.startsWith('/bots/') && from !== here && !from.startsWith(`${here}/`)
}
