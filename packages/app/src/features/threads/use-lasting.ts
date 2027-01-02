import { useEffect, useRef, useState } from 'react'

// True once `on` has been true for `ms` without a break.
export function useLasting({ on, ms }: { on: boolean; ms: number }): boolean {
  const [lasts, setLasts] = useState(false)
  useEffect(() => {
    if (!on) return setLasts(false)
    const timer = setTimeout(() => setLasts(true), ms)
    return () => clearTimeout(timer)
  }, [on, ms])
  return on && lasts
}

// True while `on` is, and for `ms` after.
export function useLingers({ on, ms }: { on: boolean; ms: number }): boolean {
  const [lingers, setLingers] = useState(on)
  useEffect(() => {
    if (on) return setLingers(true)
    const timer = setTimeout(() => setLingers(false), ms)
    return () => clearTimeout(timer)
  }, [on, ms])
  return on || lingers
}

// What goes stays for `ms` more.
export function useKept<T>({ value, ms }: { value: T | undefined; ms: number }): T | undefined {
  const last = useRef(value)
  useEffect(() => { if (value !== undefined) last.current = value })
  const lingers = useLingers({ on: value !== undefined, ms })
  return value ?? (lingers ? last.current : undefined)
}
