import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode, type Ref, type WheelEvent } from 'react'
import { ArrowDown01Icon, ArrowLeft01Icon, ArrowRight01Icon, Cancel01Icon, Tick02Icon } from '@hugeicons/core-free-icons'
import { Button, Press } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { visibleTabs } from '@/lib/visible-tabs'
import { Dialog } from '@/components/ui/dialog'
import { I } from '@/components/ui/icon'
import { PHONE, useMedia } from '@/lib/media'
import { cn } from '@/lib/utils'

const SPLIT_KEY = 'openhut.artifactSplit'
const STEP = 24
const TAB_SCROLL = 180
const OPEN_MOTION = 'duration-[240ms] ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none'
const CLOSE_MOTION = 'duration-150 ease-[cubic-bezier(0.4,0,0.2,1)]'

export const MIN_CHAT = 360
export const MIN_PANE = 360
export const DOCK_FROM = 820

export function paneWidth({ total, fraction }: { total: number; fraction: number }) {
  return Math.round(Math.min(total - MIN_CHAT, Math.max(MIN_PANE, total * fraction)))
}

export type PaneProps = { sheet?: boolean; still?: boolean; enlarged?: boolean; tabs?: ReactNode; onEnlarge?: (enlarged: boolean) => void; onClose: () => void }
export type SplitTab = { id: string; icon?: ReactNode; short?: string; label?: ReactNode; badge?: ReactNode }

export function SplitPanel({ activity = false, onSheet, row, label = 'Split panel', enlarged, closing = false, tabs, onEnlarge, onClose, children }: { activity?: boolean; onSheet?: (sheet: boolean) => void; row: HTMLElement | null; label?: string; enlarged: boolean; closing?: boolean; tabs?: ReactNode; onEnlarge: (enlarged: boolean) => void; onClose: () => void; children: (props: PaneProps) => ReactNode }) {
  const phone = useMedia(PHONE)
  const narrow = useMedia('(max-width: 900px)')
  const split = useSplit(row, closing || enlarged || phone || narrow, activity)
  const drawer = split.total > 0 && !enlarged && !phone && (narrow || split.total < DOCK_FROM)
  const sheet = split.total > 0 && (phone || drawer)
  useLayoutEffect(() => {
    onSheet?.(sheet)
    return () => onSheet?.(false)
  }, [sheet, onSheet])
  useEffect(() => { if (sheet) onEnlarge(false) }, [sheet, onEnlarge])
  if (!split.total || (sheet && closing)) return null
  if (drawer) return <Dialog size="sheet" className="flex w-[min(62vw,34rem)] min-w-[340px] max-w-[92vw] flex-col overflow-hidden" label={label} onClose={onClose}>
    {children({ sheet: true, tabs, onClose })}
  </Dialog>
  if (phone) return <Dialog size="full" className="phone:flex-col" label={label} onClose={onClose}>
    {children({ sheet: true, tabs, onClose })}
  </Dialog>
  return <SplitPane split={split} label={label} full={enlarged} closing={closing}>{(still) => children({ still, enlarged, tabs, onEnlarge, onClose })}</SplitPane>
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
  const list = useRef<HTMLDivElement>(null)
  const adaptive = tabs.some(tab => tab.short)
  const [width, setWidth] = useState(0)
  const [overflow, setOverflow] = useState({ left: false, right: false })
  const measure = useCallback(() => {
    const el = list.current
    if (!el || adaptive) return
    const left = el.scrollLeft > 2
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2
    setOverflow((prev) => prev.left === left && prev.right === right ? prev : { left, right })
  }, [adaptive])
  useLayoutEffect(() => {
    const el = adaptive ? strip.current : list.current
    if (!el) return
    const update = () => {
      if (adaptive) setWidth(el.clientWidth)
      else measure()
    }
    update()
    const resize = new ResizeObserver(update)
    resize.observe(el)
    return () => resize.disconnect()
  }, [adaptive, measure])
  useEffect(() => {
    if (!adaptive) {
      list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      measure()
    }
  }, [adaptive, active, tabs.length, measure])
  const wheel = (event: WheelEvent<HTMLDivElement>) => { if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) event.currentTarget.scrollLeft += event.deltaY }
  const scrollBy = (delta: number) => list.current?.scrollBy({ left: delta, behavior: 'smooth' })
  const visible = adaptive ? visibleTabs(tabs, active, width) : tabs
  const hidden = tabs.length - visible.length
  const selected = tabs.find(tab => tab.id === active)
  const close = (id: string) => <Button variant="ghost" size="icon-xs" aria-label="Close tab" title="Close tab" onClick={() => onClose(id)} className="absolute top-1/2 right-1 -translate-y-1/2 opacity-0 group-hover/tab:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"><I icon={Cancel01Icon} size={12} /></Button>
  const caption = (tab: SplitTab) => {
    if (tabs.length === 1 || !tab.short) return tab.label
    const same = tabs.filter(each => each.short === tab.short)
    return same.length === 1 ? tab.short : `${tab.short} ${same.indexOf(tab) + 1}`
  }
  return <div ref={strip} className="flex min-w-0 flex-1 basis-full items-center gap-0.5">
    {!adaptive && overflow.left && <Button variant="ghost" size="icon-xs" aria-label="Scroll tabs left" title="Scroll tabs left" onClick={() => scrollBy(-TAB_SCROLL)} className="shrink-0"><I icon={ArrowLeft01Icon} size={13} /></Button>}
    {visible.length > 0 && <div ref={list} role="tablist" aria-label="Open in the split" onWheel={adaptive ? undefined : wheel} onScroll={adaptive ? undefined : measure} className={cn('flex min-w-0 gap-0.5', !adaptive && 'no-scrollbar flex-1 overflow-x-auto overscroll-x-contain')}>
      {visible.map(tab => <span key={tab.id} role="tab" aria-selected={tab.id === active} className={cn('group/tab relative flex min-w-0', !adaptive && 'shrink-0')}>
        <Press ref={tab.id === active ? activeTab : undefined} onClick={() => onPick(tab.id)} title={typeof tab.label === 'string' ? tab.label : undefined}
          className={cn('flex h-7 max-w-52 min-w-0 items-center gap-1.5 rounded-md border-[0.5px] border-transparent pr-7 pl-2 text-xs font-medium', !adaptive && 'w-max min-w-28', tab.id === active ? 'bg-picked text-ink' : 'text-mute hover:bg-hover hover:text-ink')}>
          <span className="flex shrink-0">{tab.icon}</span>
          <span className="min-w-0 truncate">{caption(tab)}</span>
          {tab.badge}
        </Press>
        {close(tab.id)}
      </span>)}
    </div>}
    {!adaptive && overflow.right && <Button variant="ghost" size="icon-xs" aria-label="Scroll tabs right" title="Scroll tabs right" onClick={() => scrollBy(TAB_SCROLL)} className="shrink-0"><I icon={ArrowRight01Icon} size={13} /></Button>}
    {hidden > 0 && <span className="group/tab relative flex min-w-0">
      <DropdownMenu>
        <DropdownMenuTrigger ref={!visible.length ? activeTab : undefined} render={<Button variant="ghost" size="sm" />} aria-label="Switch tabs" className={cn('min-w-0 text-caption', !visible.length && 'h-7 rounded-md bg-picked pr-7 text-ink')}>
          {visible.length ? `+${hidden}` : <>{selected?.icon}<span className="truncate">{selected && caption(selected)}</span><span className="text-mute">· {tabs.length}</span></>}
          <I icon={ArrowDown01Icon} size={14} />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="max-w-[min(var(--available-width),340px)]">
          {tabs.map(tab => <DropdownMenuItem key={tab.id} onClick={() => onPick(tab.id)} className="h-auto min-h-8 gap-2 py-1.5">
            {tab.icon}<span className="min-w-0 flex-1 whitespace-normal [overflow-wrap:anywhere]">{tab.label}</span>
            {tab.id === active && <I icon={Tick02Icon} size={16} />}
          </DropdownMenuItem>)}
        </DropdownMenuContent>
      </DropdownMenu>
      {!visible.length && selected && close(active)}
    </span>}
  </div>
}

function useSplit(row: HTMLElement | null, suspended: boolean, activity: boolean) {
  const [total, setTotal] = useState(0)
  const key = activity ? 'openhut.activitySplit' : SPLIT_KEY
  const initial = activity ? 0.35 : 0.5
  const [fraction, setFraction] = useState(() => savedFraction(key, initial))
  useLayoutEffect(() => setFraction(savedFraction(key, initial)), [key, initial])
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
    if (save) saveFraction(key, next)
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
    onPointerUp: () => { setDrag(undefined); saveFraction(key, fraction) },
    onPointerCancel: () => { setDrag(undefined); saveFraction(key, fraction) },
    onLostPointerCapture: () => { capture.current = undefined; setDrag(undefined) },
    onDoubleClick: () => set(total * initial),
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
      event.preventDefault()
      set(width + (event.key === 'ArrowLeft' ? STEP : -STEP))
    },
  })
  return { total, fraction, dragging: !!drag, handlers }
}

function savedFraction(key: string, initial: number) {
  try {
    const saved = Number(localStorage.getItem(key))
    return saved > 0 && saved < 1 ? saved : initial
  } catch { return initial }
}

function saveFraction(key: string, fraction: number) {
  try { localStorage.setItem(key, String(fraction)) } catch { return }
}
