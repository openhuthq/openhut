import { useSyncExternalStore } from 'react'
import { reducedMotion } from './motion.ts'

export const PHONE = '(max-width: 640px), (pointer: coarse) and (max-height: 500px)'
export const TOUCH = '(pointer: coarse)'

export function useMedia(query: string) {
  return useSyncExternalStore((listener) => {
    const list = matchMedia(query)
    list.addEventListener('change', listener)
    return () => list.removeEventListener('change', listener)
  }, () => matchMedia(query).matches, () => false)
}

const SLIDE_MS = 420
const pending = new WeakMap<HTMLElement, () => void>()

export function cancelSlide(element: HTMLElement) {
  pending.get(element)?.()
}

export function slide({ element, to, done, onCancel }: { element: HTMLElement; to: string; done?: () => void; onCancel?: () => void }) {
  cancelSlide(element)
  const still = reducedMotion()
  element.style.transition = still ? 'none' : `translate ${SLIDE_MS}ms var(--ease-spring)`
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
