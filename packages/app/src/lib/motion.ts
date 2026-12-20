import { useEffect, useState } from 'react'

export const EASE_OUT = 'cubic-bezier(0.2, 0, 0, 1)'
const MS = { open: 200, close: 150 } as const

export function motionMs({ phase, reduced }: { phase: keyof typeof MS; reduced: boolean }) {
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
