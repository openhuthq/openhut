import { createContext, useContext, useEffect, useRef, type ReactNode, type RefObject } from 'react'
import type { IconSvgElement } from '@hugeicons/react'
import { ArrowLeft01Icon, ArrowRight01Icon } from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { I } from '@/components/kit'
import { slide } from '@/lib/media'
import { backs } from '@/lib/taps'
import { cn } from '@/lib/utils'

export const SheetClose = createContext<(() => void) | undefined>(undefined)

export function DoneButton() {
  const close = useContext(SheetClose)
  if (!close) return null
  return <Button type="button" variant="bare" className="ml-auto h-11 shrink-0 px-0 text-[16px] font-semibold text-hue-blue" onClick={close}>Done</Button>
}

export function SheetTitle({ title }: { title: ReactNode }) {
  return <div className="flex min-h-11 items-center gap-3 px-4 pb-2">
    <h2 className="m-0 min-w-0 flex-1 truncate text-[22px]/[28px] font-semibold">{title}</h2>
    <DoneButton />
  </div>
}

export type PushItem = { slug: string; name: string; icon: IconSvgElement; hue: string }

export const GROUPED = 'flex shrink-0 flex-col overflow-hidden rounded-2xl bg-card dark:bg-raised/40 [&>*+*]:relative [&>*+*]:before:absolute [&>*+*]:before:top-0 [&>*+*]:before:right-0 [&>*+*]:before:left-[44px] [&>*+*]:before:h-px [&>*+*]:before:bg-hair'

export function PushList({ head, items, onPick }: { head: ReactNode; items: readonly PushItem[]; onPick: (slug: string) => void }) {
  return <section aria-label="Sections" className="flex min-h-0 flex-1 animate-[levelback_.2s_ease-out] flex-col gap-4 overflow-y-auto px-4 pt-4 pb-[calc(var(--safe-bottom)+24px)]">
    <div className="flex min-h-11 items-center gap-3 px-1">{head}<DoneButton /></div>
    <div className={GROUPED}>{items.map(({ slug, name, icon, hue }) => <Button key={slug} type="button" variant="bare" onClick={() => onPick(slug)}
      className="flex min-h-11 w-full items-center gap-3 rounded-none! px-3 text-[16px]! text-ink">
      <I icon={icon} size={20} className={hue} /><span className="flex-1 text-left">{name}</span><I icon={ArrowRight01Icon} size={14} className="text-mute" />
    </Button>)}</div>
  </section>
}

export function BackButton({ label, onBack, className }: { label: string; onBack: () => void; className?: string }) {
  return <Button type="button" data-back variant="bare" className={cn('ml-2 flex h-11 w-fit items-center gap-0.5 px-1 text-[16px] text-ink', className)} onClick={onBack}><I icon={ArrowLeft01Icon} size={20} />{label}</Button>
}

export function PhoneTitle({ back, title, onBack }: { back: string; title: string; onBack: () => void }) {
  return <>
    <BackButton label={back} onBack={onBack} />
    <SheetTitle title={title} />
  </>
}

export function useEdgeBack({ page, onBack }: { page: RefObject<HTMLElement | null>; onBack: () => void }) {
  const done = useRef(onBack)
  done.current = onBack
  useEffect(() => {
    const element = page.current
    if (!element) return
    let start: { x: number; y: number } | null = null
    let last = { x: 0, at: 0 }
    let speed = 0
    let dragging = false
    const down = (event: TouchEvent) => {
      const touch = event.touches[0]
      start = touch && touch.clientX < 24 ? { x: touch.clientX, y: touch.clientY } : null
      last = { x: touch?.clientX ?? 0, at: event.timeStamp }
      speed = 0
      dragging = false
    }
    const move = (event: TouchEvent) => {
      const touch = event.touches[0]
      if (!start || !touch) return
      const dx = touch.clientX - start.x
      speed = (touch.clientX - last.x) / Math.max(1, event.timeStamp - last.at)
      last = { x: touch.clientX, at: event.timeStamp }
      if (!dragging && (dx < 6 || Math.abs(touch.clientY - start.y) > dx)) { if (dx < 0) start = null; return }
      dragging = true
      event.preventDefault()
      element.style.transition = 'none'
      element.style.translate = `${Math.max(0, dx)}px 0`
    }
    const up = (event: TouchEvent) => {
      if (!start || !dragging) { start = null; return }
      const dx = (event.changedTouches[0]?.clientX ?? start.x) - start.x
      start = null
      dragging = false
      if (backs({ dx, width: element.offsetWidth, speed })) done.current()
      else slide({ element, to: '0 0' })
    }
    element.addEventListener('touchstart', down, { passive: true })
    element.addEventListener('touchmove', move, { passive: false })
    element.addEventListener('touchend', up)
    element.addEventListener('touchcancel', up)
    return () => {
      element.removeEventListener('touchstart', down)
      element.removeEventListener('touchmove', move)
      element.removeEventListener('touchend', up)
      element.removeEventListener('touchcancel', up)
    }
  }, [page])
}

export function PushPage({ back, label, onBack, children }: { back: string; label: string; onBack: () => void; children: ReactNode }) {
  const page = useRef<HTMLElement>(null)
  useEdgeBack({ page, onBack })
  return <section ref={page} role="region" aria-label={label} className="flex min-h-0 flex-1 animate-[levelin_.2s_ease-out] flex-col pt-1">
    <PhoneTitle back={back} title={label} onBack={onBack} />
    {children}
  </section>
}
