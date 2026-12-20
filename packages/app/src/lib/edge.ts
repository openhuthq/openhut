import { useEffect, useRef, type RefObject } from 'react'
import { backs } from './taps.ts'
import { cancelSlide, slide } from './media.ts'

export function overlayOpen() {
  return !!document.querySelector(':is([role=dialog], [role=alertdialog], [role=menu], [role=listbox], [data-popup-open]):not([inert], [inert] *, [aria-hidden=true], [data-ending-style], [data-closed])')
}

const EDGE = 24
const TOASTS = '[data-toasts]'

type Swipe = { owner: Page; id: number; x: number; y: number; last: { x: number; at: number }; speed: number; element?: HTMLElement }
type Page = { page: RefObject<HTMLElement | null>; back: () => void }

let swipe: Swipe | null = null
const stack: Page[] = []

function top(): Page | undefined {
  const dialog = [...document.querySelectorAll(':is([role=dialog], [role=alertdialog]):not([aria-hidden=true], [inert], [data-ending-style], [data-closed])')].at(-1)
  const open = stack.filter((entry) => !!entry.page.current && !entry.page.current.closest('[inert], [aria-hidden=true]') && (!dialog || dialog.contains(entry.page.current)))
  return open.reverse().find((entry) => !open.some((other) => other !== entry && entry.page.current?.contains(other.page.current ?? null)))
}

function touchOf(event: TouchEvent): Touch | undefined {
  return swipe ? [...event.changedTouches].find((touch) => touch.identifier === swipe?.id) : undefined
}

function drag(share: number | null) {
  const root = document.documentElement
  if (share === null) {
    delete root.dataset.dragging
    root.style.removeProperty('--drag')
    return
  }
  root.dataset.dragging = ''
  root.style.setProperty('--drag', String(share))
}

// iOS can drop a touch without touchend (app backgrounded, a second finger, a system gesture), so a half-done swipe slides back here.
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
  const current = top()
  const element = current?.page.current
  if (!swipe || !touch) return
  if (current !== swipe.owner || !element) return reset()
  const dx = touch.clientX - swipe.x
  swipe.speed = (touch.clientX - swipe.last.x) / Math.max(1, event.timeStamp - swipe.last.at)
  swipe.last = { x: touch.clientX, at: event.timeStamp }
  if (!swipe.element && (dx < 6 || Math.abs(touch.clientY - swipe.y) > dx)) { if (dx < 0) reset(); return }
  if (!swipe.element) cancelSlide(element)
  swipe.element = element
  event.preventDefault()
  element.style.transition = 'none'
  element.style.translate = `${Math.max(0, dx)}px 0`
  drag(Math.min(1, Math.max(0, dx) / element.offsetWidth))
}

function end(event: TouchEvent) {
  const touch = touchOf(event)
  if (!swipe) return document.removeEventListener('touchmove', move)
  if (!touch) return
  document.removeEventListener('touchmove', move)
  const { element, x, speed } = swipe
  swipe = null
  const current = top()
  if (!element) return
  drag(null)
  if (current?.page.current === element && backs({ dx: touch.clientX - x, width: element.offsetWidth, speed })) current.back()
  else slide({ element, to: '0 0' })
}

if (typeof document !== 'undefined') {
  // Dialogs handle Escape through Base UI. Only the frontmost route should pop.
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
    const owner = touch && touch.clientX < EDGE ? top() : undefined
    swipe = touch && owner ? { owner, id: touch.identifier, x: touch.clientX, y: touch.clientY, last: { x: touch.clientX, at: event.timeStamp }, speed: 0 } : null
    if (swipe) document.addEventListener('touchmove', move, { passive: false })
  }, { capture: true, passive: true })
  document.addEventListener('touchend', end)
  document.addEventListener('touchcancel', reset)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') reset() })
  addEventListener('pagehide', reset)
}

// What a pushed page covers (earlier siblings of it and its ancestors) is out of reach for taps and screen readers until it pops; toasts stay reachable.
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
  return () => { stack.splice(stack.indexOf(entry), 1) }
}

export function useEdgeSwipe({ page, onBack }: { page: RefObject<HTMLElement | null>; onBack: () => void }) {
  const latest = useRef(onBack)
  latest.current = onBack
  useEffect(() => edgePage({ page, back: () => latest.current() }), [page])
}
