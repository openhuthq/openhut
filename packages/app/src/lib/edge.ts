import { useEffect, useRef, type RefObject } from 'react'
import { backs, dismisses, forwardSwipe } from './taps.ts'
import { cancelSlide, slide } from './media.ts'
import { navOffset, recentSpeed, setNavPosition, type Sample } from './nav-spring.ts'
import { haptic } from './haptics.ts'

export function overlayOpen() {
  return !!document.querySelector(':is([role=dialog], [role=alertdialog], [role=menu], [role=listbox], [data-popup-open]):not([inert], [inert] *, [aria-hidden=true], [data-ending-style], [data-closed])')
}

export type SwipeAxis = 'x' | 'y' | 'both'

const EDGE = 24
const LOCK_DISTANCE = 8
const HORIZONTAL_DOMINANCE = 1.2
const TOASTS = '[data-toasts]'
const BLOCKED = 'input[type=range], [data-no-swipe]'

type Swipe = {
  owner: Page
  id: number
  x: number
  y: number
  startOffset: number
  samples: Sample[]
  axis?: 'x' | 'y'
  size?: number
  element?: HTMLElement
  target: Element | null
  fromEdge: boolean
  crossed: boolean
}

type Page = { page: RefObject<HTMLElement | null>; back: (velocity?: number, axis?: 'x' | 'y') => void; axis?: SwipeAxis }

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

function recordSample(samples: Sample[], pos: number, at: number) {
  const prev = samples[samples.length - 1]
  if (prev && at <= prev.at) return
  samples.push({ pos, at })
  while (samples.length > 2 && at - samples[0]!.at > 120) samples.shift()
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
  const axis = swipe?.axis
  swipe = null
  if (!element) return
  slide({ element, to: '0 0', axis })
}

function move(event: TouchEvent) {
  const touch = touchOf(event)
  if (!swipe || !touch) return
  const dx = touch.clientX - swipe.x
  const dy = touch.clientY - swipe.y
  if (!swipe.element) {
    if (Math.hypot(dx, dy) < LOCK_DISTANCE) return
    const want: 'x' | 'y' = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y'
    if (want === 'x' && !swipe.fromEdge && Math.abs(dx) < Math.abs(dy) * HORIZONTAL_DOMINANCE) return reset()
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
    swipe.startOffset = navOffset(element)
    swipe.size = (want === 'x' ? element.offsetWidth : element.offsetHeight) || 390
    cancelSlide(element)
    swipe.samples = [{ pos: swipe.startOffset, at: event.timeStamp }]
  }
  const current = top(swipe.axis)
  const element = swipe.element
  if (current !== swipe.owner || !element || !swipe.axis) return reset()
  const vertical = swipe.axis === 'y'
  const dist = Math.max(0, swipe.startOffset + (vertical ? dy : dx))
  recordSample(swipe.samples, dist, event.timeStamp)
  const speed = recentSpeed(swipe.samples)
  event.preventDefault()
  const size = swipe.size || 390
  setNavPosition({ element, offset: dist, size, axis: swipe.axis })
  const hit = vertical ? dismisses({ dy: dist, height: size, speed }) : backs({ dx: dist, width: size, speed })
  if (hit && !swipe.crossed) { swipe.crossed = true; haptic.selection() }
  else if (!hit) swipe.crossed = false
}

function end(event: TouchEvent) {
  const touch = touchOf(event)
  if (!swipe) return document.removeEventListener('touchmove', move)
  if (!touch) return
  document.removeEventListener('touchmove', move)
  const { element, x, y, startOffset, samples, axis, size } = swipe
  swipe = null
  const current = top(axis)
  if (!element || !axis) return
  const dist = Math.max(0, startOffset + (axis === 'y' ? touch.clientY - y : touch.clientX - x))
  const last = samples[samples.length - 1]
  if (!last || dist !== last.pos) recordSample(samples, dist, event.timeStamp)
  const speed = recentSpeed(samples)
  const extent = size || (axis === 'y' ? element.offsetHeight : element.offsetWidth) || 390
  const committed = current?.page.current === element && (
    axis === 'y'
      ? dismisses({ dy: dist, height: extent, speed })
      : backs({ dx: dist, width: extent, speed })
  )
  if (committed) current.back(speed * 1000, axis)
  else slide({ element, to: '0 0', velocity: speed * 1000, axis })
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
  owner.back(0)
  return true
}

if (typeof document !== 'undefined') {
  addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !event.cancelable || event.defaultPrevented || event.isComposing || event.repeat) return
    if (overlayOpen()) return
    const owner = top()
    if (!owner?.page.current?.querySelector('[data-phone-nav]')) return
    event.preventDefault()
    owner.back(0)
  })
  document.addEventListener('touchstart', (event) => {
    if (swipe) reset()
    const touch = event.touches.length === 1 ? event.touches[0] : undefined
    const owner = touch ? top() : undefined
    const target = typeof Element !== 'undefined' && event.target instanceof Element ? event.target : null
    const fromEdge = !!touch && touch.clientX < EDGE
    const inside = !owner?.page.current || !target || !owner.page.current.contains || owner.page.current.contains(target) || fromEdge
    swipe = touch && owner && inside
      ? { owner, id: touch.identifier, x: touch.clientX, y: touch.clientY, startOffset: 0, samples: [], target, fromEdge, crossed: false }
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

export function useEdgeSwipe({ page, onBack, axis = 'x' }: { page: RefObject<HTMLElement | null>; onBack: (velocity?: number, axis?: 'x' | 'y') => void; axis?: SwipeAxis }) {
  const latest = useRef(onBack)
  latest.current = onBack
  useEffect(() => edgePage({ page, axis, back: (velocity, direction) => latest.current(velocity, direction) }), [page, axis])
}

export function useSwipeForward({ element, enabled, onForward }: { element: RefObject<HTMLElement | null>; enabled: boolean; onForward: () => void }) {
  const latest = useRef(onForward)
  latest.current = onForward
  useEffect(() => {
    const node = element.current
    if (!enabled || !node) return
    let drag: { id: number; x: number; y: number; samples: Sample[]; locked: boolean } | null = null
    const find = (event: TouchEvent) => [...event.changedTouches].find((each) => each.identifier === drag?.id)
    const onStart = (event: TouchEvent) => {
      const touch = event.touches.length === 1 && !overlayOpen() ? event.touches[0] : undefined
      drag = touch ? { id: touch.identifier, x: touch.clientX, y: touch.clientY, samples: [{ pos: touch.clientX, at: event.timeStamp }], locked: false } : null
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
      recordSample(drag.samples, touch.clientX, event.timeStamp)
    }
    const onEnd = (event: TouchEvent) => {
      const touch = drag?.locked ? find(event) : undefined
      const current = drag
      drag = null
      if (!touch || !current) return
      if (forwardSwipe({ dx: touch.clientX - current.x, width: node.offsetWidth || 390, speed: recentSpeed(current.samples) })) {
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
