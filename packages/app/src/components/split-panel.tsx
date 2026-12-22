import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode, type Ref, type WheelEvent } from 'react'
import { Cancel01Icon } from '@hugeicons/core-free-icons'
import { Button, Press } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { I } from '@/components/ui/icon'
import { PHONE, useMedia } from '@/lib/media'
import { cn } from '@/lib/utils'

const SPLIT_KEY = 'openhut.artifactSplit'
const STEP = 24
const OPEN_MOTION = 'duration-[240ms] ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none'
const CLOSE_MOTION = 'duration-150 ease-[cubic-bezier(0.4,0,0.2,1)]'

export const MIN_CHAT = 420
export const MIN_PANE = 360
export const DOCK_FROM = 820

export function paneWidth({ total, fraction }: { total: number; fraction: number }) {
  return Math.round(Math.min(total - MIN_CHAT, Math.max(MIN_PANE, total * fraction)))
}

export type PaneProps = { sheet?: boolean; still?: boolean; enlarged?: boolean; tabs?: ReactNode; onEnlarge?: (enlarged: boolean) => void; onClose: () => void }
export type SplitTab = { id: string; icon?: ReactNode; label?: ReactNode; badge?: ReactNode }

export function SplitPanel({ onSheet, row, label = 'Split panel', enlarged, closing = false, tabs, onEnlarge, onClose, children }: { onSheet?: (sheet: boolean) => void; row: HTMLElement | null; label?: string; enlarged: boolean; closing?: boolean; tabs?: ReactNode; onEnlarge: (enlarged: boolean) => void; onClose: () => void; children: (props: PaneProps) => ReactNode }) {
  const shown = (given: PaneProps) => children(given.sheet ? given : { ...given, tabs })
  const phone = useMedia(PHONE)
  const narrow = useMedia('(max-width: 900px)')
  const split = useSplit(row, closing || enlarged || phone || narrow)
  const sheet = split.total > 0 && (phone || narrow || split.total < DOCK_FROM)
  useLayoutEffect(() => {
    onSheet?.(sheet)
    return () => onSheet?.(false)
  }, [sheet, onSheet])
  useEffect(() => { if (sheet) onEnlarge(false) }, [sheet, onEnlarge])
  if (!split.total || (sheet && closing)) return null
  if (sheet) return <Dialog size="full" className={narrow && !phone ? 'm-0 h-dvh max-h-dvh w-screen rounded-none' : 'phone:flex-col'} label={label} onClose={onClose}>
    {shown({ sheet: true, onClose })}
  </Dialog>
  return <SplitPane split={split} label={label} full={enlarged} closing={closing}>{(still) => shown({ still, enlarged, onEnlarge, onClose })}</SplitPane>
}

export function SplitPane({ split, label, full, closing, children }: { split: ReturnType<typeof useSplit>; label: string; full: boolean; closing: boolean; children: (still: boolean) => ReactNode }) {
  const width = paneWidth({ total: split.total, fraction: split.fraction })
  const animate = !split.dragging && !full
  return <>
    <div role="separator" inert={closing} hidden={full} aria-orientation="vertical" aria-label="Resize" aria-valuenow={Math.round(width / split.total * 100)} tabIndex={0} data-dragging={split.dragging || undefined}
      className={cn('group/divider relative z-10 -mx-1 w-[9px] shrink-0 cursor-col-resize touch-none outline-none after:absolute after:inset-y-0 after:left-1 after:w-px after:bg-hair after:transition-colors hover:after:left-[3.5px] hover:after:w-0.5 hover:after:bg-mid focus-visible:after:left-[3.5px] focus-visible:after:w-0.5 focus-visible:after:bg-ink data-dragging:after:left-[3.5px] data-dragging:after:w-0.5 data-dragging:after:bg-ink',
        !split.dragging && cn('transition-opacity starting:opacity-0', OPEN_MOTION),
        closing && cn(CLOSE_MOTION, 'opacity-0'))}
      {...split.handlers(width)}>
      {split.dragging && <span className="pointer-events-none absolute top-1/2 left-1/2 z-10 -translate-1/2 rounded-md bg-ink px-1.5 py-0.5 font-mono text-xs whitespace-nowrap text-card">{width} px</span>}
    </div>
    <section inert={closing} aria-label={label} className={cn('flex overflow-hidden bg-card',
      animate && cn('transition-[width] starting:w-0', OPEN_MOTION),
      full ? 'min-w-0 flex-1' : cn('shrink-0', closing ? cn(CLOSE_MOTION, 'w-0') : 'w-(--pw)'))} style={{ '--pw': `${width}px` } as CSSProperties}>
      <div className={cn('flex flex-col',
        animate && cn('transition-[transform,opacity] starting:translate-x-[18px] starting:opacity-0', OPEN_MOTION),
        closing && !full && cn(CLOSE_MOTION, 'translate-x-[14px] opacity-0'),
        full ? 'min-w-0 flex-1' : 'w-(--pw) shrink-0')}>{children(split.dragging)}</div>
    </section>
  </>
}

export function SplitTabs({ tabs, active, activeTab, onPick, onClose }: { tabs: SplitTab[]; active: string; activeTab: Ref<HTMLButtonElement>; onPick: (id: string) => void; onClose: (id: string) => void }) {
  const strip = useRef<HTMLDivElement>(null)
  useEffect(() => { strip.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [active, tabs.length])
  const wheel = (event: WheelEvent<HTMLDivElement>) => { if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) event.currentTarget.scrollLeft += event.deltaY }
  return <div ref={strip} role="tablist" aria-label="Open in the split" onWheel={wheel} className="no-scrollbar flex min-w-0 flex-1 basis-full items-center gap-0.5 overflow-x-auto overscroll-x-contain">
    {tabs.map((tab) => <span key={tab.id} role="tab" aria-selected={tab.id === active} className="group/tab relative flex shrink-0">
      <Press ref={tab.id === active ? activeTab : undefined} onClick={() => onPick(tab.id)} className={cn('flex h-7 w-max max-w-60 min-w-40 items-center gap-1.5 rounded-md border-[0.5px] border-transparent pr-7 pl-2 text-xs font-medium', tab.id === active ? 'bg-picked text-ink' : 'text-mute hover:bg-hover hover:text-ink')}>
        <span className="flex shrink-0">{tab.icon}</span>
        <span className="min-w-0 truncate">{tab.label}</span>
        {tab.badge}
      </Press>
      <Button variant="ghost" size="icon-xs" aria-label="Close tab" title="Close tab" onClick={() => onClose(tab.id)} className="absolute top-1/2 right-1 -translate-y-1/2 opacity-0 group-hover/tab:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"><I icon={Cancel01Icon} size={12} /></Button>
    </span>)}
  </div>
}

function useSplit(row: HTMLElement | null, suspended: boolean) {
  const [total, setTotal] = useState(0)
  const [fraction, setFraction] = useState(savedFraction)
  const [drag, setDrag] = useState<{ x: number; width: number }>()
  const capture = useRef<{ element: HTMLElement; id: number }>(undefined)
  const release = () => {
    const held = capture.current
    capture.current = undefined
    if (held?.element.hasPointerCapture(held.id)) held.element.releasePointerCapture(held.id)
  }
  useLayoutEffect(() => release, [])
  useLayoutEffect(() => {
    if (!row) return
    setTotal(row.getBoundingClientRect().width)
    const observer = new ResizeObserver(([entry]) => { if (entry) setTotal(entry.contentRect.width) })
    observer.observe(row)
    return () => observer.disconnect()
  }, [row])
  useLayoutEffect(() => { if (suspended || total < DOCK_FROM) { release(); setDrag(undefined) } }, [suspended, total])
  const set = (width: number, save = true) => {
    const next = paneWidth({ total, fraction: width / total }) / total
    setFraction(next)
    if (save) saveFraction(next)
    return next
  }
  const handlers = (width: number) => ({
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (event.button || suspended || capture.current) return
      capture.current = { element: event.currentTarget, id: event.pointerId }
      event.currentTarget.setPointerCapture(event.pointerId)
      setDrag({ x: event.clientX, width })
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      if (drag && event.currentTarget.hasPointerCapture(event.pointerId)) set(drag.width - (event.clientX - drag.x), false)
    },
    onPointerUp: () => { setDrag(undefined); saveFraction(fraction) },
    onPointerCancel: () => { setDrag(undefined); saveFraction(fraction) },
    onLostPointerCapture: () => { capture.current = undefined; setDrag(undefined) },
    onDoubleClick: () => set(total / 2),
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
      event.preventDefault()
      set(width + (event.key === 'ArrowLeft' ? STEP : -STEP))
    },
  })
  return { total, fraction, dragging: !!drag, handlers }
}

function savedFraction() {
  try {
    const saved = Number(localStorage.getItem(SPLIT_KEY))
    return saved > 0 && saved < 1 ? saved : 0.5
  } catch { return 0.5 }
}

function saveFraction(fraction: number) {
  try { localStorage.setItem(SPLIT_KEY, String(fraction)) } catch { return }
}
