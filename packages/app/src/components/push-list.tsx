import { createContext, useContext, useEffect, useRef, type ReactNode, type RefObject } from 'react'
import type { IconSvgElement } from '@hugeicons/react'
import { ArrowLeft01Icon, ArrowRight01Icon } from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { I } from '@/components/kit'
import { useEdgeSwipe } from '@/lib/edge'
import { cn } from '@/lib/utils'

export const SheetClose = createContext<(() => void) | undefined>(undefined)

export function DoneButton() {
  const close = useContext(SheetClose)
  if (!close) return null
  return <Button type="button" variant="bare" className="ml-auto h-11 shrink-0 px-0 text-[16px] font-semibold text-hue-blue" onClick={close}>Done</Button>
}

export function SheetTitle({ title, done = true }: { title: ReactNode; done?: boolean }) {
  return <div className="flex min-h-11 items-start gap-3 px-4 pb-2">
    <h2 className="m-0 min-w-0 flex-1 pt-2 text-[22px]/[28px] font-semibold text-balance">{title}</h2>
    {done && <DoneButton />}
  </div>
}

export type PushItem = { slug: string; name: string; icon: IconSvgElement; hue: string }

export const GROUPED = 'flex shrink-0 flex-col overflow-hidden rounded-2xl bg-card dark:bg-raised/75 [&>*+*]:relative [&>*+*]:before:absolute [&>*+*]:before:top-0 [&>*+*]:before:right-0 [&>*+*]:before:left-[58px] [&>*+*]:before:h-px [&>*+*]:before:bg-hair'

export function PushList({ head, items, onPick }: { head: ReactNode; items: readonly PushItem[]; onPick: (slug: string) => void }) {
  return <section aria-label="Sections" className="flex min-h-0 flex-1 animate-[levelback_.2s_ease-out] flex-col gap-4 overflow-y-auto px-4 pt-4 pb-[calc(var(--safe-bottom)+24px)]">
    <div className="flex min-h-11 items-center gap-3">{head}<DoneButton /></div>
    <div className={GROUPED}>{items.map(({ slug, name, icon, hue }) => <Button key={slug} type="button" variant="bare" onClick={() => onPick(slug)}
      className="flex min-h-11 w-full items-center gap-4 rounded-none! px-3.5 text-[16px]! text-ink">
      <span className="grid w-7 shrink-0 place-items-center"><I icon={icon} size={20} className={hue} /></span><span className="flex-1 text-left">{name}</span><I icon={ArrowRight01Icon} size={14} className="text-mute" />
    </Button>)}</div>
  </section>
}

export function BackButton({ label, onBack, className }: { label: string; onBack: () => void; className?: string }) {
  return <Button type="button" data-back variant="bare" className={cn('ml-2 flex h-11 w-fit items-center gap-0.5 px-1 text-[16px] text-hue-blue', className)} onClick={onBack}><I icon={ArrowLeft01Icon} size={20} />{label}</Button>
}

export function PhoneTitle({ back, title, onBack }: { back: string; title: string; onBack: () => void }) {
  return <>
    <div className="flex items-center pr-4"><BackButton label={back} onBack={onBack} /><DoneButton /></div>
    <SheetTitle title={title} done={false} />
  </>
}

export function useEdgeBack({ page, onBack }: { page: RefObject<HTMLElement | null>; onBack: () => void }) {
  useEdgeSwipe({ page, onBack })
}

const scrolled = new Map<string, number>()

function scrollerIn(page: HTMLElement): HTMLElement | undefined {
  return [...page.querySelectorAll<HTMLElement>('*')].find((element) => element.scrollHeight > element.clientHeight && ['auto', 'scroll'].includes(getComputedStyle(element).overflowY))
}

export function PushPage({ back, label, onBack, children }: { back: string; label: string; onBack: () => void; children: ReactNode }) {
  const page = useRef<HTMLElement>(null)
  const key = `${back}›${label}`
  const leave = () => { scrolled.delete(key); onBack() }
  useEdgeBack({ page, onBack: leave })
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
  return <section ref={page} role="region" aria-label={label} className="flex min-h-0 flex-1 animate-[levelin_.2s_ease-out] flex-col pt-4" onScrollCapture={(event) => { if (event.target instanceof HTMLElement && event.target !== page.current) scrolled.set(key, event.target.scrollTop) }}>
    <PhoneTitle back={back} title={label} onBack={leave} />
    {children}
  </section>
}
