import { useEffect, useRef, type RefObject } from 'react'
import { backs, dismisses, forwardSwipe } from './taps.ts'
import { cancelSlide, slide } from './media.ts'
import { haptic } from './haptics.ts'

export function overlayOpen() {
  return !!document.querySelector(':is([role=dialog], [role=alertdialog], [role=menu], [role=listbox], [data-popup-open]):not([inert], [inert] *, [aria-hidden=true], [data-ending-style], [data-closed])')
}

export type SwipeAxis = 'x' | 'y' | 'both'

const EDGE = 24
const TOASTS = '[data-toasts]'
const BLOCKED = 'input[type=range], [data-no-swipe]'

type Swipe = {
  owner: Page
  id: number
  x: number
  y: number
  lastX: number
  lastY: number
  at: number
  speed: number
  axis?: 'x' | 'y'
  size?: number
  element?: HTMLElement
  target: Element | null
  fromEdge: boolean
  crossed: boolean
}

type Page = { page: RefObject<HTMLElement | null>; back: () => void; axis?: SwipeAxis }

let swipe: Swipe | null = null
const stack: Page[] = []

function top(axis?: 'x' | 'y'): Page | undefined {
  const dialog = [...document.querySelectorAll(':is([role=dialog], [role=alertdialog]):not([aria-hidden=true], [inert], [data-ending-style], [data-closed])')].at(-1)
  const open = stack.filter((entry) => !!entry.page.current && !entry.page.current.closest('[inert], [aria-hidden=true]') && (!dialog || dialog.contains(entry.page.current)))
  const accepts = (entry: Page) => !axis || (entry.axis ?? 'x') === 'both' || (entry.axis ?? 'x') === axis
  const leaf = [...open].reverse().find((entry) => !open.some((other) => other !== entry && entry.page.current?.contains(other.page.current ?? null))) ?? open.at(-1)
  if (!axis || (leaf && accepts(leaf))) return leaf
  return [...open].reverse().find(accepts)
}

function touchOf(event: TouchEvent): Touch | undefined {
  return swipe ? [...event.changedTouches].find((touch) => touch.identifier === swipe?.id) : undefined
}

function drag(share: number | null, vertical = false) {
  const root = document.documentElement
  if (share === null) {
    delete root.dataset.dragging
    root.style.removeProperty('--drag')
    root.style.removeProperty('--sheet-drag')
    return
  }
  root.dataset.dragging = ''
  root.style.setProperty(vertical ? '--sheet-drag' : '--drag', String(share))
}

function scrollsAlong({ target, stop, axis }: { target: Element | null; stop: HTMLElement; axis: 'x' | 'y' }): boolean {
  for (let node = target; node && node !== stop; node = node.parentElement) {
    if (!(node instanceof HTMLElement)) continue
    if (node.matches?.(BLOCKED)) return true
    if (axis === 'x' && node.dataset?.swipeOpen === 'true') return true
    const style = typeof getComputedStyle === 'function' ? getComputedStyle(node) : undefined
    if (!style) continue
    if (axis === 'x' && ['auto', 'scroll'].includes(style.overflowX) && node.scrollWidth > node.clientWidth + 2 && node.scrollLeft > 1) return true
    if (axis === 'y' && ['auto', 'scroll'].includes(style.overflowY) && node.scrollHeight > node.clientHeight + 2 && node.scrollTop > 1) return true
  }
  return false
}

function reset() {
  document.removeEventListener('touchmove', move)
  const element = swipe?.element
  swipe = null
  if (!element) return
  drag(null)
  slide({ element, to: '0 0' })
}

function move(event: TouchEvent) {
  const touch = touchOf(event)
  if (!swipe || !touch) return
  const dt = Math.max(1, event.timeStamp - swipe.at)
  const dx = touch.clientX - swipe.x
  const dy = touch.clientY - swipe.y
  if (!swipe.element) {
    if (Math.hypot(dx, dy) < 6) return
    const want: 'x' | 'y' = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y'
    const candidate = top(want)
    const element = candidate?.page.current
    const delta = want === 'x' ? dx : dy
    const allowed = candidate?.axis ?? 'x'
    if (!candidate || !element || delta <= 0) return reset()
    if (allowed !== 'both' && allowed !== want) return reset()
    if ((want === 'y' || !swipe.fromEdge) && scrollsAlong({ target: swipe.target, stop: element, axis: want })) return reset()
    swipe.owner = candidate
    swipe.axis = want
    swipe.element = element
    swipe.size = (want === 'x' ? element.offsetWidth : element.offsetHeight) || 1
    cancelSlide(element)
    element.style.animation = 'none'
    element.style.transition = 'none'
  }
  const current = top(swipe.axis)
  const element = swipe.element
  if (current !== swipe.owner || !element || !swipe.axis) return reset()
  const vertical = swipe.axis === 'y'
  const dist = Math.max(0, vertical ? dy : dx)
  swipe.speed = (vertical ? touch.clientY - swipe.lastY : touch.clientX - swipe.lastX) / dt
  swipe.lastX = touch.clientX
  swipe.lastY = touch.clientY
  swipe.at = event.timeStamp
  event.preventDefault()
  element.style.translate = vertical ? `0 ${dist}px` : `${dist}px 0`
  const size = swipe.size || 1
  drag(Math.min(1, dist / size), vertical)
  const hit = vertical ? dismisses({ dy: dist, height: size, speed: swipe.speed }) : backs({ dx: dist, width: size, speed: swipe.speed })
  if (hit && !swipe.crossed) { swipe.crossed = true; haptic.selection() }
  else if (!hit) swipe.crossed = false
}

function end(event: TouchEvent) {
  const touch = touchOf(event)
  if (!swipe) return document.removeEventListener('touchmove', move)
  if (!touch) return
  document.removeEventListener('touchmove', move)
  const { element, x, y, speed, axis } = swipe
  swipe = null
  const current = top(axis)
  if (!element) return
  const committed = current?.page.current === element && (
    axis === 'y'
      ? dismisses({ dy: touch.clientY - y, height: element.offsetHeight || 1, speed })
      : backs({ dx: touch.clientX - x, width: element.offsetWidth || 1, speed })
  )
  if (committed) {
    current.back()
    drag(null)
  } else {
    drag(null)
    slide({ element, to: '0 0' })
  }
}

export function handleBack(): boolean {
  if (typeof document === 'undefined') return false
  const popup = document.querySelector(':is([role=menu], [role=listbox]):not([inert], [inert] *, [aria-hidden=true], [data-ending-style], [data-closed])')
  if (popup) {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    return true
  }
  const owner = top()
  if (!owner) return false
  owner.back()
  return true
}

if (typeof document !== 'undefined') {
  addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !event.cancelable || event.defaultPrevented || event.isComposing || event.repeat) return
    if (overlayOpen()) return
    const owner = top()
    if (!owner?.page.current?.querySelector('[data-phone-nav]')) return
    event.preventDefault()
    owner.back()
  })
  document.addEventListener('touchstart', (event) => {
    if (swipe) reset()
    const touch = event.touches.length === 1 ? event.touches[0] : undefined
    const owner = touch ? top() : undefined
    const target = typeof Element !== 'undefined' && event.target instanceof Element ? event.target : null
    const fromEdge = !!touch && touch.clientX < EDGE
    const inside = !owner?.page.current || !target || !owner.page.current.contains || owner.page.current.contains(target) || fromEdge
    swipe = touch && owner && inside
      ? { owner, id: touch.identifier, x: touch.clientX, y: touch.clientY, lastX: touch.clientX, lastY: touch.clientY, at: event.timeStamp, speed: 0, target, fromEdge, crossed: false }
      : null
    if (swipe) document.addEventListener('touchmove', move, { passive: false })
  }, { capture: true, passive: true })
  document.addEventListener('touchend', end)
  document.addEventListener('touchcancel', reset)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') reset() })
  addEventListener('pagehide', reset)
}

const held = new WeakMap<HTMLElement, number>()

export function coverBelow(page: HTMLElement): () => void {
  const covered: HTMLElement[] = []
  const cover = (under: Element) => {
    if (!(under instanceof HTMLElement) || under.matches(TOASTS)) return
    if (under.querySelector(TOASTS)) return [...under.children].forEach(cover)
    const count = held.get(under) ?? 0
    if (!count && under.inert) return
    held.set(under, count + 1)
    under.inert = true
    covered.push(under)
  }
  for (let at: Element | null = page; at && at !== document.body; at = at.parentElement) {
    for (let under = at.previousElementSibling; under; under = under.previousElementSibling) cover(under)
  }
  return () => {
    for (const element of covered) {
      const count = (held.get(element) ?? 1) - 1
      held.set(element, count)
      if (!count) element.inert = false
    }
  }
}

export function edgePage(entry: Page): () => void {
  stack.push(entry)
  return () => {
    const at = stack.indexOf(entry)
    if (at >= 0) stack.splice(at, 1)
  }
}

export function useEdgeSwipe({ page, onBack, axis = 'x' }: { page: RefObject<HTMLElement | null>; onBack: () => void; axis?: SwipeAxis }) {
  const latest = useRef(onBack)
  latest.current = onBack
  useEffect(() => edgePage({ page, axis, back: () => latest.current() }), [page, axis])
}

export function useSwipeForward({ element, enabled, onForward }: { element: RefObject<HTMLElement | null>; enabled: boolean; onForward: () => void }) {
  const latest = useRef(onForward)
  latest.current = onForward
  useEffect(() => {
    const node = element.current
    if (!enabled || !node) return
    let drag: { id: number; x: number; y: number; lastX: number; at: number; speed: number; locked: boolean } | null = null
    const find = (event: TouchEvent) => [...event.changedTouches].find((each) => each.identifier === drag?.id)
    const onStart = (event: TouchEvent) => {
      const touch = event.touches.length === 1 && !overlayOpen() ? event.touches[0] : undefined
      drag = touch ? { id: touch.identifier, x: touch.clientX, y: touch.clientY, lastX: touch.clientX, at: event.timeStamp, speed: 0, locked: false } : null
    }
    const onMove = (event: TouchEvent) => {
      const touch = drag && find(event)
      if (!drag || !touch) return
      const dx = touch.clientX - drag.x
      if (!drag.locked) {
        if (Math.hypot(dx, touch.clientY - drag.y) < 10) return
        if (dx >= 0 || Math.abs(touch.clientY - drag.y) > Math.abs(dx)) { drag = null; return }
        drag.locked = true
      }
      drag.speed = (touch.clientX - drag.lastX) / Math.max(1, event.timeStamp - drag.at)
      drag.lastX = touch.clientX
      drag.at = event.timeStamp
    }
    const onEnd = (event: TouchEvent) => {
      const touch = drag?.locked ? find(event) : undefined
      const current = drag
      drag = null
      if (!touch || !current) return
      if (forwardSwipe({ dx: touch.clientX - current.x, width: node.offsetWidth || 390, speed: current.speed })) {
        haptic.selection()
        latest.current()
      }
    }
    const clear = () => { drag = null }
    node.addEventListener('touchstart', onStart, { passive: true })
    node.addEventListener('touchmove', onMove, { passive: true })
    node.addEventListener('touchend', onEnd, { passive: true })
    node.addEventListener('touchcancel', clear, { passive: true })
    return () => {
      node.removeEventListener('touchstart', onStart)
      node.removeEventListener('touchmove', onMove)
      node.removeEventListener('touchend', onEnd)
      node.removeEventListener('touchcancel', clear)
    }
  }, [element, enabled])
}
