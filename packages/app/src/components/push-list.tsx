import { PageHeader } from '@/components/ui/page-header'
import { PhoneNav } from '@/components/phone-nav'
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import type { IconSvgElement } from '@hugeicons/react'
import { ArrowRight01Icon } from '@hugeicons/core-free-icons'
import { Press } from '@/components/ui/button'
import { I } from '@/components/ui/icon'
import { coverBelow, useEdgeSwipe } from '@/lib/edge'
import { PHONE, slide } from '@/lib/media'
import { clearNavUnder, enterNav, setNavRest } from '@/lib/nav-spring'
import { useScrollMemory } from '@/lib/scroll-memory'

const useSyncEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect

export const SheetClose = createContext<(() => void) | undefined>(undefined)

export function PhoneHeader({ title, label, onClose, action, back }: { title: ReactNode; label: string; onClose?: () => void; action?: ReactNode; back?: boolean }) {
  const dismiss = useContext(SheetClose)
  const exit = onClose ?? dismiss
  if (!exit) throw new Error('PhoneHeader needs an exit or a SheetClose provider')
  return <PageHeader title={title} actions={action}
    leading={<PhoneNav back={back} label={back ? 'Back' : `Close ${label}`} onClick={exit} />} />
}

export type PushItem = { slug: string; name: string; icon: IconSvgElement; hue: string }

const GROUPED = 'flex shrink-0 flex-col overflow-hidden rounded-2xl bg-card dark:bg-raised/75 [&>*+*]:relative [&>*+*]:before:absolute [&>*+*]:before:top-0 [&>*+*]:before:right-0 [&>*+*]:before:left-[58px] [&>*+*]:before:h-px [&>*+*]:before:bg-hair'

export function PushList<T extends PushItem>({ head, items, onPick, group, label, inline = false, scrollKey }: { head: ReactNode; label: string; items: readonly T[]; onPick: (slug: string) => void; group?: (item: T) => string; inline?: boolean; scrollKey?: string }) {
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null)
  useScrollMemory({ key: scrollKey ?? '', element: scrollKey ? scroller : null })
  const groups = new Map<string, T[]>()
  for (const item of items) {
    const title = group?.(item) ?? ''
    const rows = groups.get(title)
    if (rows) rows.push(item)
    else groups.set(title, [item])
  }
  return <section aria-label={inline ? label : 'Sections'} data-moves={inline ? undefined : true} className={inline ? 'flex min-h-0 flex-1 flex-col bg-canvas' : 'push-under flex min-h-0 flex-1 flex-col'}>
    {inline
      ? <header className="mb-2 flex h-11 shrink-0 items-center px-4"><h1 className="m-0 text-[20px]/[26px] font-semibold tracking-[-.02em] text-ink">{head}</h1></header>
      : <PhoneHeader label={label} title={head} />}
    <div ref={setScroller} data-scroll-root={inline || undefined} className="no-scrollbar flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto overscroll-contain px-4 pb-6">
      {[...groups].map(([title, rows]) => <div key={title} className="flex shrink-0 flex-col gap-2">
        {title && <h3 className="m-0 px-3.5 text-xs font-medium text-mute">{title}</h3>}
        <div className={GROUPED}>{rows.map(({ slug, name, icon, hue }) => <Press key={slug} data-push-label={name} onClick={() => onPick(slug)}
          className="flex min-h-[52px] w-full items-center gap-3.5 rounded-none! px-4 py-3 text-base! text-ink">
          <span className="grid w-7 shrink-0 place-items-center"><I icon={icon} size={20} className={hue} /></span><span className="flex-1 text-left">{name}</span><I icon={ArrowRight01Icon} size={14} className="text-mute" />
        </Press>)}</div>
      </div>)}
    </div>
  </section>
}

export function PhoneTitle({ back, title, onBack }: { back: string; title: string; onBack: () => void }) {
  return <PhoneHeader back label={back} title={title} onClose={onBack} />
}

export function useEdgeBack({ page, onBack }: { page: RefObject<HTMLElement | null>; onBack: (velocity?: number) => void }) {
  useEdgeSwipe({ page, onBack })
}

// Base UI may restore focus to the popup on the first frame after a trigger unmounts.
export function afterPageChange(run: () => void) {
  let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(run) })
  return () => cancelAnimationFrame(frame)
}

const scrolled = new Map<string, number>()

function scrollerIn(page: HTMLElement): HTMLElement | undefined {
  return [...page.querySelectorAll<HTMLElement>('*')].find((element) => element.scrollHeight > element.clientHeight && ['auto', 'scroll'].includes(getComputedStyle(element).overflowY))
}

export const PushBack = createContext<(() => void) | undefined>(undefined)

export function PushPage({ back, label, onBack, customHeader, children }: { customHeader?: boolean; back: string; label: string; onBack: () => void; children: ReactNode }) {
  const page = useRef<HTMLElement>(null)
  const key = `${back}›${label}`
  const leave = (velocity = 0) => {
    scrolled.delete(key)
    const element = page.current
    if (!element || !matchMedia(PHONE).matches) return onBack()
    if (element.style.pointerEvents === 'none') return
    element.style.pointerEvents = 'none'
    slide({ element, to: '100% 0', velocity, done: onBack, onCancel: () => {
      element.style.pointerEvents = ''
    } })
  }
  useEdgeBack({ page, onBack: (velocity) => {
    const element = page.current
    const inner = element?.querySelector<HTMLButtonElement>('[data-subpage] [data-back]')
    if (!element || !inner) return leave(velocity)
    slide({ element, to: '0 0' })
    inner.click()
  } })
  useSyncEffect(() => {
    const element = page.current
    if (!element || !matchMedia(PHONE).matches) return
    // Inside a sheet that is still rising, the page arrives with it.
    if (element.closest('[role=dialog]')?.getAnimations().length) {
      element.style.animation = 'none'
      setNavRest(element)
    } else enterNav(element)
    return () => clearNavUnder(element)
  }, [])
  useEffect(() => {
    const element = page.current
    if (!element || !matchMedia(PHONE).matches) return
    const dialog = element.closest('[role="dialog"]')
    const row = dialog?.querySelector<HTMLElement>(`[data-push-label="${CSS.escape(label)}"]`)
    const uncover = coverBelow(element)
    // Let the dialog and any autofocus field settle before choosing a fallback.
    const cancel = afterPageChange(() => {
      if (!element.contains(document.activeElement) && !element.closest('[inert], [aria-hidden="true"]')) {
        (element.querySelector<HTMLElement>('[data-subpage] [data-back]') ?? element.querySelector<HTMLElement>('header [data-back]'))?.focus({ preventScroll: true })
      }
    })
    return () => {
      cancel()
      uncover()
      if (row) afterPageChange(() => {
        if (element.isConnected || !row.isConnected || row.closest('[inert], [aria-hidden=true]')) return
        row.focus({ preventScroll: true })
        row.scrollIntoView({ block: 'nearest' })
      })
    }
  }, [label])
  useEffect(() => {
    const top = scrolled.get(key)
    const element = page.current
    if (!top || !element) return
    const restore = () => { const scroller = scrollerIn(element); if (scroller) scroller.scrollTop = top; return !!scroller && scroller.scrollTop >= top - 1 }
    if (restore()) return
    const watch = new ResizeObserver(() => { if (restore()) watch.disconnect() })
    watch.observe(element, { box: 'border-box' })
    for (const child of element.querySelectorAll('*')) watch.observe(child)
    const quit = setTimeout(() => watch.disconnect(), 1500)
    return () => { watch.disconnect(); clearTimeout(quit) }
  }, [key])
  return <section ref={page} role="region" aria-label={label} data-push data-moves className="flex min-h-0 flex-1 animate-level flex-col phone:absolute phone:inset-0 phone:z-10 phone:[&:has([data-subpage])>header]:hidden phone:bg-canvas phone:shadow-[-10px_0_28px_oklch(0%_0_0/.08)] dark:phone:shadow-[-12px_0_32px_oklch(0%_0_0/.4)]" onScrollCapture={(event) => { if (event.target instanceof HTMLElement && event.target !== page.current) scrolled.set(key, event.target.scrollTop) }}>
    {!customHeader && <PhoneTitle back={back} title={label} onBack={() => leave(0)} />}
    <PushBack value={() => leave(0)}>{children}</PushBack>
  </section>
}
