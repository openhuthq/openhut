import { useCallback, useSyncExternalStore } from 'react'
import { animateNav, cancelNav, navOffset, type NavAxis } from './nav-spring.ts'

export const PHONE = '(max-width: 640px), (pointer: coarse) and (max-height: 500px)'
export const TOUCH = '(pointer: coarse)'

const lists = new Map<string, MediaQueryList>()
const listOf = (query: string) => lists.get(query) ?? lists.set(query, matchMedia(query)).get(query)!

export function useMedia(query: string) {
  const subscribe = useCallback((listener: () => void) => {
    const list = listOf(query)
    list.addEventListener('change', listener)
    return () => list.removeEventListener('change', listener)
  }, [query])
  return useSyncExternalStore(subscribe, () => listOf(query).matches, () => false)
}

export function dragged(element: HTMLElement): boolean {
  return navOffset(element) > 0
}

export function cancelSlide(element: HTMLElement) {
  cancelNav(element)
}

export function slide({ element, to, velocity = 0, axis, done, onCancel }: {
  element: HTMLElement; to: string; velocity?: number; axis?: NavAxis; done?: () => void; onCancel?: () => void
}) {
  const parts = to.trim().split(/\s+/)
  const vertical = axis === 'y' || (axis === undefined && parts[0] === '0' && parseFloat(parts[1] ?? '0') > 0)
  const resolvedAxis: NavAxis = vertical ? 'y' : 'x'
  const fallback = typeof innerWidth !== 'undefined' ? (vertical ? innerHeight : innerWidth) : 390
  const size = (vertical ? element.offsetHeight : element.offsetWidth) || fallback
  const raw = vertical ? (parts[1] ?? '0') : (parts[0] ?? '0')
  const target = raw.endsWith('%') ? (parseFloat(raw) / 100) * size : parseFloat(raw) || 0
  animateNav({ element, to: target, velocity, size, axis: resolvedAxis, done, onCancel })
}
