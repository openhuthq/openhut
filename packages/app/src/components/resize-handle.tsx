import { useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { cn } from '@/lib/utils'

export function useResizable({ key, label, min, max = Infinity, room, edge }: { key: string; label: string; min: number; max?: number; room: number; edge: 'left' | 'right' }) {
  const [width, setWidth] = useState(() => saved(key))
  const [dragging, setDragging] = useState(false)
  const resize = (next: number) => {
    const clamped = Math.round(Math.max(min, Math.min(next, max, innerWidth - room)))
    setWidth(clamped)
    save(key, clamped)
  }
  const drag = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.parentElement?.getBoundingClientRect()
    if (!box) return
    event.preventDefault()
    setDragging(true)
    const move = (each: globalThis.PointerEvent) => resize(edge === 'left' ? box.right - each.clientX : each.clientX - box.left)
    const up = () => {
      setDragging(false)
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', up)
    }
    addEventListener('pointermove', move)
    addEventListener('pointerup', up)
  }
  const step = (event: KeyboardEvent<HTMLDivElement>) => {
    const grow = { ArrowLeft: edge === 'left', ArrowRight: edge === 'right' }[event.key]
    if (grow === undefined) return
    event.preventDefault()
    resize((event.currentTarget.parentElement?.offsetWidth ?? min) + (grow ? 24 : -24))
  }
  const reset = () => {
    setWidth(null)
    save(key, null)
  }
  const style = width === null ? undefined : { '--resized': `${width}px` } as CSSProperties
  const handle = <div role="separator" aria-orientation="vertical" aria-label={label} title="Drag to resize, double-click to reset" tabIndex={0} onPointerDown={drag} onKeyDown={step} onDoubleClick={reset}
    className={cn('absolute inset-y-0 z-10 w-2 cursor-col-resize touch-none outline-none after:absolute after:inset-y-0 after:w-0.5 after:bg-transparent after:transition-colors hover:after:bg-hair focus-visible:after:bg-ring/60 phone:hidden', edge === 'left' ? 'left-0 after:left-0' : 'right-0 after:right-0', dragging && 'after:bg-hair')} />
  return { sized: width !== null, style, dragging, handle }
}

function saved(key: string): number | null {
  try { return Number(localStorage.getItem(key)) || null } catch { return null }
}

function save(key: string, width: number | null) {
  try {
    if (width === null) localStorage.removeItem(key)
    else localStorage.setItem(key, String(width))
  } catch { return }
}
