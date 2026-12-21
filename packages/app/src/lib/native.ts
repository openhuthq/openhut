import { commitsFirst, dragFrom, dragMoved, echoOf, isTap, strays, type Drag, type Sent } from '@/lib/taps'
import { handleBack } from '@/lib/edge'
import { haptic } from '@/lib/haptics'
import { scrollTopActive } from '@/lib/scroll-memory'
import { navigate } from '@/lib/router'
import { Capacitor } from '@capacitor/core'
import { App } from '@capacitor/app'
import { Browser } from '@capacitor/browser'
import { Keyboard, KeyboardStyle } from '@capacitor/keyboard'
import { Preferences } from '@capacitor/preferences'
import { PushNotifications } from '@capacitor/push-notifications'
import { SplashScreen } from '@capacitor/splash-screen'
import { withHut, withoutHut, type Hut } from './huts.ts'
export { signInUrl } from './huts.ts'
import { BASE, inSheet } from './base.ts'
import { keyboardTracker } from './keyboard.ts'
import { openhut } from './openhut.ts'

const INSTANCE = 'instance'
const HUTS = 'huts'
const LAST_LINK = 'last-link'

export type { Hut } from './huts.ts'
export const LAUNCHER = Capacitor.getPlatform() === 'android' ? 'https://localhost' : 'capacitor://localhost'
const HOSTED_LAUNCHER = 'https://openhut.dev/phone/'

export function inLauncher(): boolean {
  return location.origin === LAUNCHER || location.href.startsWith(HOSTED_LAUNCHER)
}

export function hereUrl(): string {
  return `${location.origin}${BASE}`
}

export function isPhone(): boolean {
  return Capacitor.isNativePlatform()
}

export const desktopOs = /OpenHutDesktop\/(mac|windows|linux)/.exec(navigator.userAgent)?.[1]
if (desktopOs) document.documentElement.dataset.desktop = desktopOs

if (isPhone()) {
  // Older iOS shells replay a covered tap into the next document. Stop that
  // synthetic touch before clickOnTap or a component can activate a new target.
  if (Capacitor.getPlatform() === 'ios') {
    const discardReplay = (event: PointerEvent) => {
      if (!event.isTrusted && event.pointerType === 'touch') event.stopImmediatePropagation()
    }
    window.addEventListener('pointerdown', discardReplay, true)
    window.addEventListener('pointerup', discardReplay, true)
  }
  clickOnTap()
  scrollStrayDrags()
  commitBeforeSubmit()
  document.documentElement.dataset.native = ''
  document.addEventListener('dragstart', (event) => event.preventDefault())
  document.addEventListener('keydown', (event) => {
    const field = event.target instanceof Element && event.target.closest('input, textarea, [contenteditable]')
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'a' && !field) event.preventDefault()
  }, true)
  void Keyboard.setAccessoryBarVisible({ isVisible: false })
  void Keyboard.addListener('keyboardWillShow', ({ keyboardHeight }) => keyboard(keyboardHeight))
  void Keyboard.addListener('keyboardWillHide', () => keyboard(0))
  const typing = () => document.activeElement instanceof HTMLElement && document.activeElement.matches('input, textarea, [contenteditable]')
  const settleKeyboard = () => setTimeout(() => { if (!typing()) keyboard(0) }, 150)
  document.addEventListener('focusout', settleKeyboard)
  window.addEventListener('resize', settleKeyboard)
  document.addEventListener('visibilitychange', () => { if (document.hidden) keyboard(0) })
  document.addEventListener('click', (event) => {
    const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href^="http"]') : null
    if (!link || !inSheet({ url: link.href, target: link.target, here: location.href })) return
    event.preventDefault()
    void Browser.open({ url: link.href, presentationStyle: 'popover' })
  })
  // WKWebView hands any new window (target=_blank, window.open) to Safari, outside the app and its sign-in.
  window.open = (url) => { if (url) void Browser.open({ url: new URL(url, location.href).href, presentationStyle: 'popover' }); return null }
  void App.addListener('backButton', ({ canGoBack }) => {
    if (handleBack()) return
    if (canGoBack) history.back()
    else void App.minimizeApp()
  })
  window.addEventListener('openhut:scroll-top', () => scrollTopActive())
  const pushTheme = () => syncNativeTheme(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light')
  window.addEventListener('themechange', pushTheme)
  pushTheme()
}

function androidShell(): { setTheme?: (look: string) => void; clearNotifications?: () => void } | undefined {
  return (window as unknown as { openhutAndroid?: { setTheme?: (look: string) => void; clearNotifications?: () => void } }).openhutAndroid
}

export function syncNativeTheme(look: 'light' | 'dark'): void {
  if (!isPhone()) return
  const dark = look === 'dark'
  shell()?.postMessage(`theme:${look}`)
  androidShell()?.setTheme?.(look)
  void Keyboard.setStyle({ style: dark ? KeyboardStyle.Dark : KeyboardStyle.Light }).catch(() => undefined)
  void import('@capacitor/status-bar').then(async ({ StatusBar, Style }) => {
    await StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light })
    if (Capacitor.getPlatform() === 'android') await StatusBar.setBackgroundColor({ color: dark ? '#161616' : '#fcfcfc' })
  }).catch(() => undefined)
}

export function syncBadge(count: number): void {
  const safe = Math.max(0, Math.floor(count))
  if (isPhone()) {
    shell()?.postMessage(`badge:${safe}`)
    if (safe === 0) {
      androidShell()?.clearNotifications?.()
      if (Capacitor.isPluginAvailable('PushNotifications')) void PushNotifications.removeAllDeliveredNotifications().catch(() => undefined)
    }
  }
  const badge = navigator as Navigator & { setAppBadge?: (n: number) => Promise<void>; clearAppBadge?: () => Promise<void> }
  if (safe > 0) void badge.setAppBadge?.(safe)?.catch?.(() => undefined)
  else void badge.clearAppBadge?.()?.catch?.(() => undefined)
}

const moveKeyboard = keyboardTracker(document.documentElement)

function keyboard(height: number) {
  if (moveKeyboard(height) !== 'opened') return
  const field = document.activeElement
  if (!(field instanceof HTMLElement) || !field.matches('input, textarea')) return
  setTimeout(() => {
    if (document.activeElement === field && document.documentElement.hasAttribute('data-keyboard')) field.scrollIntoView({ block: 'nearest' })
  }, 320)
}

export async function scan(): Promise<string | undefined> {
  const { CapacitorBarcodeScanner, CapacitorBarcodeScannerTypeHint } = await import('@capacitor/barcode-scanner')
  const { ScanResult } = await CapacitorBarcodeScanner.scanBarcode({ hint: CapacitorBarcodeScannerTypeHint.QR_CODE })
  return ScanResult || undefined
}

let signingIn = ''

export async function signIn(url: URL): Promise<void> {
  if (signingIn === url.href) return
  signingIn = url.href
  location.href = url.href
}

export async function savedInstance(): Promise<string | undefined> {
  return (await Preferences.get({ key: INSTANCE })).value ?? undefined
}

export async function forgetInstance(): Promise<void> {
  await Preferences.remove({ key: INSTANCE })
  location.replace(`${LAUNCHER}/?scan`)
}

export async function savedHuts(): Promise<Hut[]> {
  const value = (await Preferences.get({ key: HUTS })).value
  try { return value ? JSON.parse(value) as Hut[] : [] } catch { return [] }
}

export async function rememberHut(hut: Hut): Promise<void> {
  await Preferences.set({ key: HUTS, value: JSON.stringify(withHut({ huts: await savedHuts(), hut })) })
  await Preferences.set({ key: INSTANCE, value: hut.origin })
}

export async function openHut(origin: string, known?: string): Promise<void> {
  shell()?.postMessage(`opening:\n${origin}`)
  const huts = await savedHuts()
  const name = huts.find((each) => each.origin === origin)?.name ?? known
  const shared = huts.filter((each) => each.name === name).length > 1
  shell()?.postMessage(`opening:${name ? `${name}${shared ? ` (${new URL(origin).hostname})` : ''}` : new URL(origin).host}\n${origin}`)
  await Preferences.set({ key: INSTANCE, value: origin })
  location.href = `${origin}/`
}

export function coverLoad(): void {
  shell()?.postMessage('opening:')
}

export function addHut(): void {
  navigate(`/add-hut?add=${encodeURIComponent(hereUrl())}`)
}

export async function leaveHut(origin: string): Promise<void> {
  const left = withoutHut({ huts: await savedHuts(), origin })
  await Preferences.set({ key: HUTS, value: JSON.stringify(left) })
  const next = left[0]
  if (next) return openHut(next.origin)
  return forgetInstance()
}

export async function forgetHut(origin: string): Promise<void> {
  const left = withoutHut({ huts: await savedHuts(), origin })
  await Preferences.set({ key: HUTS, value: JSON.stringify(left) })
  if (await savedInstance() !== origin) return
  if (left[0]) await Preferences.set({ key: INSTANCE, value: left[0].origin })
  else await Preferences.remove({ key: INSTANCE })
}

export function onLink(handler: (url: string) => void): () => void {
  if (!isPhone()) return () => {}
  void App.getLaunchUrl().then(async (launch) => {
    if (!launch?.url || (await Preferences.get({ key: LAST_LINK })).value === launch.url) return
    await Preferences.set({ key: LAST_LINK, value: launch.url })
    handler(launch.url)
  })
  const listener = App.addListener('appUrlOpen', ({ url }) => { void Preferences.set({ key: LAST_LINK, value: url }); handler(url) })
  return () => void listener.then((it) => it.remove())
}

// An entry screen may unmount for a redirect before the frame runs.
export function shown(): (() => void) | undefined {
  if (!isPhone() || window.top !== window) return
  const frame = requestAnimationFrame(() => {
    shell()?.postMessage('shown')
    void SplashScreen.hide({ fadeOutDuration: 0 })
  })
  return () => cancelAnimationFrame(frame)
}

export function openInApp({ url, onClosed }: { url: string; onClosed: () => void }): () => void {
  const listener = Browser.addListener('browserFinished', onClosed)
  void Browser.open({ url, presentationStyle: 'popover' })
  return () => void listener.then((it) => it.remove())
}

export function closeInApp(): void {
  void Browser.close().catch(() => undefined)
}

let camera = 'unasked'
window.addEventListener('openhut:camera', (event) => { camera = String((event as CustomEvent<string>).detail) })

export function cameraDenied(): boolean {
  return camera === 'denied'
}

function shell(): { postMessage: (body: string) => void } | undefined {
  return (window as unknown as { webkit?: { messageHandlers?: { openhut?: { postMessage: (body: string) => void } } } }).webkit?.messageHandlers?.openhut
}

export function cameraAllowed(): Promise<boolean> {
  const bridge = shell()
  if (!bridge) return Promise.resolve(true)
  return new Promise((resolve) => {
    const settle = (event: Event) => {
      window.removeEventListener('openhut:camera', settle)
      resolve((event as CustomEvent<string>).detail === 'allowed')
    }
    window.addEventListener('openhut:camera', settle)
    bridge.postMessage('camera')
  })
}

export function onCameraAllowed(handler: () => void): () => void {
  const listen = (event: Event) => { if ((event as CustomEvent<string>).detail === 'allowed') handler() }
  window.addEventListener('openhut:camera', listen)
  return () => window.removeEventListener('openhut:camera', listen)
}

const LONG_PRESS_MS = 450

function clickOnTap() {
  const FIELD = 'input, textarea, select, label, [contenteditable]'
  let down: { x: number; y: number; at: number; id: number } | undefined
  let sent: Sent[] = []
  let hold: ReturnType<typeof setTimeout> | undefined
  let held = false
  let swallowUntil = 0
  const release = () => { clearTimeout(hold); hold = undefined }
  document.addEventListener('pointerdown', (event) => {
    release()
    held = false
    swallowUntil = 0
    down = event.pointerType === 'touch' && event.isPrimary ? { x: event.clientX, y: event.clientY, at: event.timeStamp, id: event.pointerId } : undefined
    const target = event.target instanceof Element ? event.target : undefined
    if (down && target && !target.closest(FIELD)) hold = setTimeout(() => {
      held = true
      swallowUntil = Date.now() + 1500
      haptic.medium()
      const under = target.isConnected ? target : document.elementFromPoint(event.clientX, event.clientY)
      under?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: event.clientX, clientY: event.clientY, view: window }))
    }, LONG_PRESS_MS)
  }, true)
  document.addEventListener('pointermove', (event) => { if (down && Math.hypot(event.clientX - down.x, event.clientY - down.y) > 10) release() }, true)
  document.addEventListener('pointercancel', release, true)
  document.addEventListener('pointerup', (event) => {
    release()
    const start = down
    down = undefined
    if (!start || event.pointerId !== start.id || held) return
    const up = { x: event.clientX, y: event.clientY, at: event.timeStamp }
    const target = document.elementFromPoint(up.x, up.y)
    if (!isTap({ down: start, up }) || !target || target.closest(FIELD)) return
    sent = [...sent.filter((each) => each.until >= Date.now()), { x: up.x, y: up.y, until: Date.now() + 700 }]
    for (const type of ['mousedown', 'mouseup', 'click']) target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: up.x, clientY: up.y, view: window, detail: 1 }))
  }, true)
  const echo = (event: MouseEvent) => {
    if (event.isTrusted && Date.now() < swallowUntil) {
      event.preventDefault()
      event.stopImmediatePropagation()
      return
    }
    const at = event.isTrusted ? echoOf({ sent, x: event.clientX, y: event.clientY, now: Date.now() }) : -1
    if (at < 0) return
    if (event.type === 'click') sent = sent.filter((_, index) => index !== at)
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  for (const type of ['mousedown', 'mouseup', 'click'] as const) document.addEventListener(type, echo, true)
}

function scrollStrayDrags() {
  let drag: Drag | null = null
  let from: Element | null = null
  let driving = false
  const flush = (ended = false) => {
    if (!drag || !from || !drag.pending || !strays({ drag, ended })) return
    const scroller = scrollerOf(from)
    if (scroller) scroller.scrollTop += drag.pending
    driving = true
    drag = { ...drag, pending: 0 }
  }
  document.addEventListener('touchstart', (event) => {
    const touch = event.touches.length === 1 ? event.touches[0] : undefined
    from = event.target instanceof Element ? event.target : null
    driving = false
    drag = touch && from && !from.closest('input, textarea, select, [contenteditable]') ? dragFrom({ x: touch.clientX, y: touch.clientY }) : null
  }, { capture: true, passive: true })
  document.addEventListener('pointercancel', () => { if (drag) drag = { ...drag, taken: true } }, true)
  document.addEventListener('scroll', (event) => {
    if (!drag || !from || driving || !(event.target instanceof Element)) return
    if (event.target.contains(from)) drag = { ...drag, native: true }
    else if (drag.taken && !drag.stray) { drag = { ...drag, stray: true }; flush() }
  }, true)
  window.addEventListener('touchmove', (event) => {
    const touch = event.touches[0]
    if (!drag || !touch || event.touches.length > 1 || event.defaultPrevented) { drag = null; return }
    drag = dragMoved({ drag, x: touch.clientX, y: touch.clientY })
    flush()
  }, { passive: true })
  const end = () => flush(true)
  document.addEventListener('touchend', end, true)
  document.addEventListener('touchcancel', end, true)
}

function scrollerOf(from: Element | null): HTMLElement | null {
  for (let element = from; element; element = element.parentElement) {
    if (!(element instanceof HTMLElement)) continue
    const style = getComputedStyle(element)
    if (!['auto', 'manipulation'].includes(style.touchAction) && !style.touchAction.includes('pan-y')) return null
    if (['auto', 'scroll'].includes(style.overflowY) && element.scrollHeight > element.clientHeight) return element
  }
  return null
}

let committing = false

function commitBeforeSubmit() {
  document.addEventListener('submit', (event) => {
    const form = event.target
    const field = document.activeElement
    if (committing || !(form instanceof HTMLFormElement) || !(field instanceof HTMLElement) || !commitsFirst({ form, field })) return
    event.preventDefault()
    event.stopImmediatePropagation()
    const submitter = event instanceof SubmitEvent ? event.submitter : null
    void commitTyping().then(() => {
      committing = true
      form.requestSubmit(submitter instanceof HTMLElement && form.contains(submitter) ? submitter : undefined)
      committing = false
    })
  }, true)
}

const COMMIT_WAIT_MS = 300

function commitTyping(): Promise<void> {
  const bridge = shell()
  if (!bridge) return Promise.resolve()
  return new Promise((resolve) => {
    const done = () => { removeEventListener('openhut:committed', done); resolve() }
    addEventListener('openhut:committed', done)
    setTimeout(done, COMMIT_WAIT_MS)
    bridge.postMessage('commit')
  })
}

let pushing = false

export async function registerPush(): Promise<void> {
  if (pushing || !isPhone() || !Capacitor.isPluginAvailable('PushNotifications')) return
  pushing = true
  await PushNotifications.addListener('registration', ({ value }) => void openhut.fetch({ path: '/api/push/devices', init: { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: value }) } }))
  await PushNotifications.addListener('pushNotificationActionPerformed', ({ notification }) => {
    const url = (notification.data as { url?: unknown }).url
    if (typeof url === 'string' && new URL(url).origin === location.origin) location.assign(url)
  })
  const { receive } = await PushNotifications.requestPermissions()
  if (receive === 'granted') await PushNotifications.register()
}
