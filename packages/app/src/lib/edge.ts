import { useEffect, useRef, type RefObject } from 'react'
import { backs } from '@/lib/taps'
import { slide } from '@/lib/media'

const EDGE = 24

type Swipe = { id: number; x: number; y: number; last: { x: number; at: number }; speed: number; dragging: boolean }
type Page = { page: RefObject<HTMLElement | null>; back: () => void; onDrag?: (share: number | null) => void }

let swipe: Swipe | null = null
const stack: Page[] = []

function top(): Page | undefined {
  const dialog = [...document.querySelectorAll('[role=dialog]:not([data-ending-style]):not([data-closed])')].at(-1)
  return [...stack].reverse().find((entry) => !dialog || (!!entry.page.current && dialog.contains(entry.page.current)))
}

function touchOf(event: TouchEvent): Touch | undefined {
  return swipe ? [...event.changedTouches].find((touch) => touch.identifier === swipe?.id) : undefined
}

if (typeof document !== 'undefined') {
  document.addEventListener('touchstart', (event) => {
    const touch = event.touches.length === 1 ? event.touches[0] : undefined
    swipe = touch && touch.clientX < EDGE ? { id: touch.identifier, x: touch.clientX, y: touch.clientY, last: { x: touch.clientX, at: event.timeStamp }, speed: 0, dragging: false } : null
    if (swipe) document.addEventListener('touchmove', move, { passive: false })
  }, { capture: true, passive: true })
  const move = (event: TouchEvent) => {
    const touch = touchOf(event)
    const current = top()
    const element = current?.page.current
    if (!swipe || !touch || !current || !element) return
    const dx = touch.clientX - swipe.x
    swipe.speed = (touch.clientX - swipe.last.x) / Math.max(1, event.timeStamp - swipe.last.at)
    swipe.last = { x: touch.clientX, at: event.timeStamp }
    if (!swipe.dragging && (dx < 6 || Math.abs(touch.clientY - swipe.y) > dx)) { if (dx < 0) swipe = null; return }
    swipe.dragging = true
    event.preventDefault()
    element.style.transition = 'none'
    element.style.translate = `${Math.max(0, dx)}px 0`
    current.onDrag?.(Math.min(1, Math.max(0, dx) / element.offsetWidth))
  }
  const end = (event: TouchEvent) => {
    const touch = touchOf(event)
    if (!swipe) return document.removeEventListener('touchmove', move)
    if (!touch) return
    document.removeEventListener('touchmove', move)
    const { dragging, x, speed } = swipe
    swipe = null
    const current = top()
    const element = current?.page.current
    if (!dragging || !current || !element) return
    current.onDrag?.(null)
    if (backs({ dx: touch.clientX - x, width: element.offsetWidth, speed })) current.back()
    else slide({ element, to: '0 0' })
  }
  document.addEventListener('touchend', end)
  document.addEventListener('touchcancel', end)
}

export function useEdgeSwipe({ page, onBack, onDrag }: { page: RefObject<HTMLElement | null>; onBack: () => void; onDrag?: (share: number | null) => void }) {
  const latest = useRef({ onBack, onDrag })
  latest.current = { onBack, onDrag }
  useEffect(() => {
    const entry: Page = { page, back: () => latest.current.onBack(), onDrag: (share) => latest.current.onDrag?.(share) }
    stack.push(entry)
    return () => { stack.splice(stack.indexOf(entry), 1) }
  }, [page])
}
