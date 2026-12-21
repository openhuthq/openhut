import { reducedMotion } from './motion.ts'

export type NavAxis = 'x' | 'y'

export const SPRING_STIFFNESS = 420
export const SPRING_DAMPING = 41
export const PARALLAX_RATIO = 0.3

const MAX_SUBSTEP = 1 / 120
const MAX_FRAME_DT = 1 / 20
const STOP_POSITION = 0.35
const STOP_VELOCITY = 12
const MAX_VELOCITY = 4200

type State = {
  offset: number
  axis: NavAxis
  size: number
  frame: number | null
  cancel?: () => void
  under: HTMLElement | null
  scrim: HTMLElement | null
  backdrop: HTMLElement | null
}

const states = new WeakMap<HTMLElement, State>()

export type Sample = { pos: number; at: number }

// Smooth over the trailing ~80ms so iOS 120Hz zero-delta final touchmove frames never kill flick speed.
export function recentSpeed(samples: readonly Sample[]): number {
  if (samples.length < 2) return 0
  const last = samples[samples.length - 1]!
  const cutoff = last.at - 80
  let first = samples[samples.length - 2]!
  for (let i = samples.length - 2; i >= 0; i--) {
    const entry = samples[i]!
    if (entry.at < cutoff) break
    first = entry
  }
  const dt = last.at - first.at
  if (dt <= 0) return 0
  return (last.pos - first.pos) / dt
}

export function stepSpring({ pos, vel, target, dt }: { pos: number; vel: number; target: number; dt: number }): { pos: number; vel: number; settled: boolean } {
  let remaining = Math.min(Math.max(dt, 0), MAX_FRAME_DT)
  let x = pos
  let v = Math.max(-MAX_VELOCITY, Math.min(MAX_VELOCITY, vel))
  while (remaining > 0) {
    const step = Math.min(remaining, MAX_SUBSTEP)
    const force = -SPRING_STIFFNESS * (x - target) - SPRING_DAMPING * v
    v += force * step
    x += v * step
    remaining -= step
  }
  const settled = Math.abs(target - x) <= STOP_POSITION && Math.abs(v) <= STOP_VELOCITY
  return settled ? { pos: target, vel: 0, settled: true } : { pos: x, vel: v, settled: false }
}

function isNested(element: HTMLElement): boolean {
  return typeof element.hasAttribute === 'function' && element.hasAttribute('data-push')
}

function isSlide(element: HTMLElement): boolean {
  return typeof element.hasAttribute === 'function' && (element.hasAttribute('data-slide') || element.hasAttribute('data-push'))
}

function findUnder(element: HTMLElement): HTMLElement | null {
  if (typeof document === 'undefined' || typeof HTMLElement === 'undefined' || !isSlide(element)) return null
  if (isNested(element)) {
    for (let sibling = element.previousElementSibling; sibling; sibling = sibling.previousElementSibling) {
      if (sibling instanceof HTMLElement && sibling.classList?.contains('push-under')) return sibling
    }
    return null
  }
  return document.querySelector<HTMLElement>('.pushable')
}

function findScrim(element: HTMLElement): HTMLElement | null {
  if (typeof HTMLElement === 'undefined') return null
  const prev = element.previousElementSibling
  if (prev instanceof HTMLElement && typeof prev.hasAttribute === 'function' && prev.hasAttribute('data-nav-scrim')) return prev
  return null
}

function findBackdrop(element: HTMLElement, axis: NavAxis): HTMLElement | null {
  if (axis !== 'y' || typeof document === 'undefined') return null
  if (isSlide(element)) return null
  const list = document.querySelectorAll?.<HTMLElement>('.sheet-backdrop')
  return list && list.length ? list[list.length - 1] ?? null : null
}

function scrimMax(): number {
  if (typeof document === 'undefined') return 0.06
  return document.documentElement?.dataset?.theme === 'dark' ? 0.14 : 0.06
}

function applyFrame({ element, offset, size, axis, under, scrim, backdrop, resting }: {
  element: HTMLElement; offset: number; size: number; axis: NavAxis; under: HTMLElement | null; scrim: HTMLElement | null; backdrop: HTMLElement | null; resting: boolean
}) {
  const progress = size > 0 ? Math.max(0, Math.min(1, offset / size)) : 0
  if (axis === 'y') {
    element.style.transform = resting && offset === 0 ? '' : `translate3d(0, ${offset.toFixed(2)}px, 0)`
    if (backdrop) backdrop.style.opacity = resting && progress === 0 ? '' : (1 - progress).toFixed(4)
    return
  }
  element.style.transform = resting && offset === 0 ? '' : `translate3d(${offset.toFixed(2)}px, 0, 0)`
  if (under) {
    const shift = -PARALLAX_RATIO * (1 - progress) * size
    under.style.transform = resting && progress >= 1 ? '' : `translate3d(${shift.toFixed(2)}px, 0, 0)`
  }
  if (scrim) {
    const alpha = resting ? 0 : (1 - progress) * scrimMax()
    scrim.style.opacity = alpha <= 0.001 ? '0' : alpha.toFixed(4)
  }
}

function ensureState(element: HTMLElement, axis: NavAxis, size?: number): State {
  const existing = states.get(element)
  const measured = size || (axis === 'y' ? element.offsetHeight : element.offsetWidth) || 390
  if (existing) {
    existing.axis = axis
    existing.size = measured
    existing.under ??= findUnder(element)
    existing.scrim ??= findScrim(element)
    existing.backdrop ??= findBackdrop(element, axis)
    return existing
  }
  const fresh: State = {
    offset: 0,
    axis,
    size: measured,
    frame: null,
    under: findUnder(element),
    scrim: findScrim(element),
    backdrop: findBackdrop(element, axis),
  }
  states.set(element, fresh)
  return fresh
}

export function navOffset(element: HTMLElement): number {
  return states.get(element)?.offset ?? 0
}

export function cancelNav(element: HTMLElement) {
  const state = states.get(element)
  if (!state) return
  if (state.frame !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(state.frame)
  state.frame = null
  const onCancel = state.cancel
  state.cancel = undefined
  onCancel?.()
}

export function setNavPosition({ element, offset, size, axis }: { element: HTMLElement; offset: number; size: number; axis: NavAxis }) {
  const state = ensureState(element, axis, size)
  if (state.frame !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(state.frame)
  state.frame = null
  const onCancel = state.cancel
  state.cancel = undefined
  onCancel?.()
  element.style.animation = 'none'
  const clamped = Math.max(0, offset)
  state.offset = clamped
  applyFrame({ element, offset: clamped, size: state.size, axis, under: state.under, scrim: state.scrim, backdrop: state.backdrop, resting: false })
}

export function setNavRest(element: HTMLElement) {
  const state = ensureState(element, 'x')
  state.offset = 0
  applyFrame({ element, offset: 0, size: state.size, axis: 'x', under: state.under, scrim: state.scrim, backdrop: null, resting: true })
}

export function clearNavUnder(element: HTMLElement) {
  const state = states.get(element)
  const under = state?.under ?? findUnder(element)
  cancelNav(element)
  states.delete(element)
  if (!under) return
  if (!isNested(element) && typeof document !== 'undefined' && document.querySelector('[data-slide]:not([data-push])')) return
  under.style.transform = ''
}

export function animateNav({ element, from, to, velocity = 0, size, axis = 'x', done, onCancel }: {
  element: HTMLElement; from?: number; to: number; velocity?: number; size?: number; axis?: NavAxis; done?: () => void; onCancel?: () => void
}) {
  const state = ensureState(element, axis, size)
  cancelNav(element)
  const start = from ?? state.offset
  const target = Math.max(0, to)
  const still = reducedMotion() || (target === start && Math.abs(velocity) < STOP_VELOCITY) || typeof requestAnimationFrame !== 'function'
  if (still) {
    state.offset = target
    applyFrame({ element, offset: target, size: state.size, axis, under: state.under, scrim: state.scrim, backdrop: state.backdrop, resting: true })
    done?.()
    return
  }
  let pos = start
  let vel = velocity
  let lastAt = typeof performance !== 'undefined' ? performance.now() : Date.now()
  state.offset = pos
  state.cancel = onCancel
  applyFrame({ element, offset: pos, size: state.size, axis, under: state.under, scrim: state.scrim, backdrop: state.backdrop, resting: false })

  const tick = (now: number) => {
    const dt = Math.max(0.001, (now - lastAt) / 1000)
    lastAt = now
    const next = stepSpring({ pos, vel, target, dt })
    pos = next.pos
    vel = next.vel
    state.offset = pos
    if (next.settled) {
      state.frame = null
      state.cancel = undefined
      applyFrame({ element, offset: target, size: state.size, axis, under: state.under, scrim: state.scrim, backdrop: state.backdrop, resting: true })
      if (element.isConnected !== false) done?.()
      return
    }
    applyFrame({ element, offset: pos, size: state.size, axis, under: state.under, scrim: state.scrim, backdrop: state.backdrop, resting: false })
    state.frame = requestAnimationFrame(tick)
  }
  state.frame = requestAnimationFrame(tick)
}

export function enterNav(element: HTMLElement) {
  element.style.animation = 'none'
  const width = element.offsetWidth || (typeof innerWidth !== 'undefined' ? innerWidth : 390)
  if (reducedMotion() || width <= 0 || typeof requestAnimationFrame !== 'function') {
    setNavRest(element)
    return
  }
  animateNav({ element, from: width, to: 0, velocity: 0, size: width, axis: 'x' })
}
