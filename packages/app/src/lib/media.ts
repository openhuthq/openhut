import { useCallback, useSyncExternalStore } from 'react'
import { reducedMotion } from './motion.ts'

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

const SLIDE_MS = 280
const pending = new WeakMap<HTMLElement, () => void>()

export function dragged(element: HTMLElement): boolean {
  return element.style.translate.split(' ').some((part) => parseFloat(part) > 0)
}

export function cancelSlide(element: HTMLElement) {
  pending.get(element)?.()
}

export function slide({ element, to, done, onCancel }: { element: HTMLElement; to: string; done?: () => void; onCancel?: () => void }) {
  cancelSlide(element)
  const still = reducedMotion() || (to === '0 0' && !dragged(element))
  element.style.transition = still ? 'none' : `translate ${SLIDE_MS}ms var(--ease-nav)`
  element.style.translate = to
  if (!done) return
  if (still) return done()
  const cancel = () => {
    clearTimeout(timer)
    element.removeEventListener('transitionend', finish)
    pending.delete(element)
  }
  const finish = (event?: TransitionEvent) => {
    if (event && (event.target !== element || event.propertyName !== 'translate')) return
    cancel()
    if (element.isConnected) done()
  }
  const timer = setTimeout(finish, SLIDE_MS + 100)
  pending.set(element, () => { cancel(); onCancel?.() })
  element.addEventListener('transitionend', finish)
}
