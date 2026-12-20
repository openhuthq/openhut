import { useEffect, useRef, useState, type ReactNode } from 'react'
import { TOUCH, useMedia } from '@/lib/media'
import { swipeEnd } from '@/lib/taps'

const WIDTH = 88

export function SwipeAction({ disabled, label, tone = 'bg-fail', onAction, children }: { disabled?: boolean; label: string; tone?: string; onAction: () => void; children: ReactNode }) {
  const touch = useMedia(TOUCH)
  const [shift, setShift] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const now = useRef(0)
  now.current = shift
  useEffect(() => {
    const element = box.current
    if (disabled) { setShift(0); return }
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
      }
      if (start.axis !== 'x' || (start.base === 0 && dx > 0)) return
      event.preventDefault()
      setShift(Math.min(0, Math.max(-WIDTH * 1.5, start.base + dx)))
    }
    const up = () => {
      const was = start
      start = undefined
      if (was?.axis === 'x') setShift(swipeEnd({ shift: now.current, width: WIDTH }))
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
  return <div ref={box} className="relative">
    {!disabled && shift < 0 && <button type="button" className={`absolute inset-y-0 right-0 z-10 flex items-center justify-center overflow-hidden rounded-r-2xl text-base font-medium text-white ${tone}`} style={{ width: -shift }} onClick={() => { setShift(0); onAction() }}>{label}</button>}
    <div onClickCapture={(event) => { if (now.current !== 0) { event.preventDefault(); event.stopPropagation(); setShift(0) } }}>{children}</div>
  </div>
}
