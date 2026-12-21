import { useEffect, useRef, useState } from 'react'
import { Spinner } from '@/components/ui/spinner'
import { haptic } from '@/lib/haptics'
import { PHONE, useMedia } from '@/lib/media'
import { cn } from '@/lib/utils'

const THRESHOLD = 64
const MAX_PULL = 96

export function usePullToRefresh({ container, onRefresh }: { container: HTMLElement | null; onRefresh: () => Promise<unknown> | void }) {
  const phone = useMedia(PHONE)
  const [pull, setPull] = useState(0)
  const [refreshing, setRefreshing] = useState(false)
  const latest = useRef(onRefresh)
  latest.current = onRefresh

  useEffect(() => {
    if (!phone || !container) return
    let drag: { x: number; y: number; dist: number; crossed: boolean } | null = null
    let active = false
    const onStart = (event: TouchEvent) => {
      const touch = !active && event.touches.length === 1 && container.scrollTop <= 0 ? event.touches[0] : undefined
      drag = touch ? { x: touch.clientX, y: touch.clientY, dist: 0, crossed: false } : null
    }
    const onMove = (event: TouchEvent) => {
      const touch = drag && event.touches[0]
      if (!drag || !touch || active) return
      if (container.scrollTop > 0) { drag = null; setPull(0); return }
      const dy = touch.clientY - drag.y
      if (dy <= 6 || Math.abs(touch.clientX - drag.x) > dy) {
        if (drag.dist > 0) { drag.dist = 0; setPull(0) }
        return
      }
      drag.dist = Math.min(MAX_PULL, dy * 0.45)
      setPull(drag.dist)
      const hit = drag.dist >= THRESHOLD
      if (hit && !drag.crossed) { drag.crossed = true; haptic.selection() }
      else if (!hit) drag.crossed = false
    }
    const onEnd = () => {
      const triggered = !!drag && drag.dist >= THRESHOLD && !active
      drag = null
      if (!triggered) return setPull(0)
      active = true
      setRefreshing(true)
      setPull(44)
      haptic.light()
      void Promise.resolve(latest.current()).finally(() => {
        setTimeout(() => { active = false; setRefreshing(false); setPull(0) }, 250)
      })
    }
    container.addEventListener('touchstart', onStart, { passive: true })
    container.addEventListener('touchmove', onMove, { passive: true })
    container.addEventListener('touchend', onEnd, { passive: true })
    container.addEventListener('touchcancel', onEnd, { passive: true })
    return () => {
      container.removeEventListener('touchstart', onStart)
      container.removeEventListener('touchmove', onMove)
      container.removeEventListener('touchend', onEnd)
      container.removeEventListener('touchcancel', onEnd)
    }
  }, [phone, container])

  return { pull, refreshing, ready: pull >= THRESHOLD }
}

export function PullIndicator({ pull, refreshing, ready }: { pull: number; refreshing: boolean; ready: boolean }) {
  if (!pull && !refreshing) return null
  let text = 'Pull to refresh'
  if (refreshing) text = 'Refreshing…'
  else if (ready) text = 'Release to refresh'
  return <div data-pull role="status" aria-live="polite" className="hidden shrink-0 items-center justify-center overflow-hidden text-mute transition-[height,opacity] duration-150 phone:flex" style={{ height: `${Math.round(pull)}px`, opacity: Math.min(1, pull / 32) }}>
    <span className={cn('inline-flex items-center gap-1.5 text-xs font-medium', ready && 'text-ink')}>
      <Spinner className={cn('size-4', !refreshing && 'animate-none')} />
      {text}
    </span>
  </div>
}
