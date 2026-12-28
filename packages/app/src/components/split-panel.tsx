import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { Dialog } from '@/components/ui/dialog'
import { PHONE, useMedia } from '@/lib/media'
import { cn } from '@/lib/utils'

const SPLIT_KEY = 'openhut.artifactSplit'
const STEP = 24
const OPEN_MOTION = 'duration-[240ms] ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none'
const CLOSE_MOTION = 'duration-150 ease-[cubic-bezier(0.4,0,0.2,1)]'

export const MIN_CHAT = 360
export const MIN_PANE = 360
export const DOCK_FROM = MIN_CHAT + MIN_PANE

export function paneWidth({ total, fraction }: { total: number; fraction: number }) {
  return Math.round(Math.min(total - MIN_CHAT, Math.max(MIN_PANE, total * fraction)))
}

export type PaneProps = { sheet?: boolean; still?: boolean; enlarged?: boolean; onEnlarge?: (enlarged: boolean) => void; onClose: () => void }

export function SplitPanel({ activity = false, fitVisible, onSheet, row, label = 'Split panel', enlarged, closing = false, onEnlarge, onClose, children }: { activity?: boolean; fitVisible?: boolean; onSheet?: (sheet: boolean) => void; row: HTMLElement | null; label?: string; enlarged: boolean; closing?: boolean; onEnlarge: (enlarged: boolean) => void; onClose: () => void; children: (props: PaneProps) => ReactNode }) {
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
    {children({ sheet: true, onClose })}
  </Dialog>
  if (phone) return <Dialog size="full" fitVisible={fitVisible} className={fitVisible ? 'phone:flex-col [container-type:size]' : 'phone:flex-col'} label={label} onClose={onClose}>
    {children({ sheet: true, onClose })}
  </Dialog>
  return <SplitPane split={split} label={label} full={enlarged} closing={closing}>{(still) => children({ still, enlarged, onEnlarge, onClose })}</SplitPane>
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
