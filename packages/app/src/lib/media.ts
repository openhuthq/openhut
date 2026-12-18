import { useSyncExternalStore } from 'react'
import { reducedMotion } from './motion.ts'

export const PHONE = '(max-width: 640px), (pointer: coarse) and (max-height: 500px)'
export const TOUCH = '(pointer: coarse)'

export function useMedia(query: string) {
  return useSyncExternalStore((listener) => {
    const list = matchMedia(query)
    list.addEventListener('change', listener)
    return () => list.removeEventListener('change', listener)
  }, () => matchMedia(query).matches)
}

const EASE = 'translate .42s var(--ease-spring), scale .4s cubic-bezier(.22, 1, .36, 1), filter .4s cubic-bezier(.22, 1, .36, 1), padding-bottom .32s cubic-bezier(.25, .9, .3, 1), margin-bottom .32s cubic-bezier(.25, .9, .3, 1), max-height .32s cubic-bezier(.25, .9, .3, 1), height .32s cubic-bezier(.25, .9, .3, 1)'
const SLIDE_MS = 420

export function slide({ element, to, done }: { element: HTMLElement; to: string; done?: () => void }) {
  const still = reducedMotion()
  element.style.transition = still ? 'none' : EASE
  element.style.translate = to
  if (!done) return
  if (still) return done()
  let left = false
  const finish = (event?: Event) => {
    if (left || (event && event.target !== element)) return
    left = true
    element.removeEventListener('transitionend', finish)
    done()
  }
  element.addEventListener('transitionend', finish)
  setTimeout(finish, SLIDE_MS + 100)
}
