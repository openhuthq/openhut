import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Press } from '@/components/ui/button'
import { haptic } from '@/lib/haptics'
import { TOUCH, useMedia } from '@/lib/media'
import { swipeEnd } from '@/lib/taps'
import { cn } from '@/lib/utils'

const WIDTH = 88

export function SwipeAction({ disabled, label, tone = 'bg-fail', onAction, children }: { disabled?: boolean; label: string; tone?: string; onAction: () => void; children: ReactNode }) {
  const touch = useMedia(TOUCH)
  const [open, setOpen] = useState(false)
  const [dragging, setDragging] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const now = useRef(0)
  const crossed = useRef(false)
  const shift = (to: number) => {
    now.current = to
    box.current?.style.setProperty('--swipe', `${to}px`)
  }
  const close = () => {
    shift(0)
    crossed.current = false
    setOpen(false)
  }
  useEffect(() => {
    const element = box.current
    if (disabled) return close()
    if (!touch || !element) return
    let start: { x: number; y: number; base: number; axis?: 'x' | 'y' } | undefined
    const down = (event: TouchEvent) => {
      const point = event.touches.length === 1 ? event.touches[0] : undefined
      start = point && { x: point.clientX, y: point.clientY, base: now.current }
    }
    const move = (event: TouchEvent) => {
      const point = event.touches[0]
      if (!start || !point) return
      const dx = point.clientX - start.x
      const dy = point.clientY - start.y
      if (!start.axis) {
        if (Math.hypot(dx, dy) < 8) return
        start.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
        if (start.axis === 'x') setDragging(true)
      }
      if (start.axis !== 'x' || (start.base === 0 && dx > 0)) return
      event.preventDefault()
      const next = Math.min(0, Math.max(-WIDTH * 1.5, start.base + dx))
      shift(next)
      const past = next < -WIDTH / 2
      if (past && !crossed.current) { crossed.current = true; haptic.selection() }
      else if (!past && crossed.current) crossed.current = false
    }
    const up = () => {
      const was = start
      start = undefined
      setDragging(false)
      if (was?.axis !== 'x') return
      const settled = swipeEnd({ shift: now.current, width: WIDTH })
      shift(settled)
      crossed.current = settled < 0
      setOpen(settled < 0)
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
  }, [touch, disabled])
  if (!touch) return <>{children}</>
  return <div ref={box} data-swipe-open={open ? 'true' : undefined} className="relative">
    {!disabled && <div inert={!open} className="pointer-events-none absolute inset-0 z-10 overflow-hidden rounded-r-2xl">
      <Press data-swipe-track className={cn('pointer-events-auto absolute inset-y-0 right-0 flex w-[132px] translate-x-[calc(100%+var(--swipe,0px))] items-center justify-center pr-11 text-base font-medium text-white', !dragging && 'transition-transform duration-200 ease-(--ease-spring)', tone)} onClick={() => { haptic.light(); close(); onAction() }}>{label}</Press>
    </div>}
    <div onClickCapture={(event) => { if (now.current !== 0) { event.preventDefault(); event.stopPropagation(); close() } }}>{children}</div>
  </div>
}
