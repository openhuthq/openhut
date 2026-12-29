import { useEffect, useLayoutEffect, useRef, useState } from 'react'

export const EASE_OUT = 'cubic-bezier(0.2, 0, 0, 1)'
const MS = { open: 200, close: 150 } as const

function motionMs({ phase, reduced }: { phase: keyof typeof MS; reduced: boolean }) {
  return reduced ? 0 : MS[phase]
}

export function reducedMotion() {
  try { return matchMedia('(prefers-reduced-motion: reduce)').matches } catch { return false }
}

export function instantMotion() {
  return reducedMotion() || (typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches)
}

export function usePresence(open: boolean) {
  const [mounted, setMounted] = useState(open)
  useEffect(() => {
    if (open) return setMounted(true)
    const wait = setTimeout(() => setMounted(false), motionMs({ phase: 'close', reduced: instantMotion() }))
    return () => clearTimeout(wait)
  }, [open])
  return { mounted: open || mounted, closing: !open && mounted }
}

export function useLast<T>(value: T | null | undefined): T | undefined {
  const [last, setLast] = useState(value ?? undefined)
  if (value != null && value !== last) setLast(value)
  return value ?? last
}

const HEIGHT = 'height'

// Whatever changes height in the chat goes through here, so the messages around it glide instead of jumping.
export function easeHeight({ el, from }: { el: HTMLElement; from: number }) {
  for (const each of el.getAnimations()) if (each.id === HEIGHT) each.cancel()
  const to = el.offsetHeight
  if (!from || from === to || instantMotion()) return
  el.animate([{ height: `${from}px`, overflow: 'clip' }, { height: `${to}px`, overflow: 'clip' }], { id: HEIGHT, duration: MS.open, easing: EASE_OUT })
}

export function useEasedHeight<T extends HTMLElement>(shape: unknown) {
  const box = useRef<T>(null)
  const was = useRef({ shape, ...placeOf(null) })
  if (was.current.shape !== shape) was.current = { shape, ...placeOf(box.current) }
  useLayoutEffect(() => {
    const { height, log, top } = was.current
    if (box.current) easeHeight({ el: box.current, from: height })
    if (log) log.scrollTop = top
  }, [shape])
  return box
}

// Measuring the new height lets the browser pull a chat that is at its end down in one step, so its place is kept too.
function placeOf(el: HTMLElement | null) {
  const log = el?.closest<HTMLElement>('[aria-live]')
  return { height: el?.offsetHeight ?? 0, log, top: log?.scrollTop ?? 0 }
}
