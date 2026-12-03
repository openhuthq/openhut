import { echoOf, isTap, type Sent } from '@/lib/taps'
import { navigate } from '@/lib/router'
import { Capacitor } from '@capacitor/core'
import { App } from '@capacitor/app'
import { Browser } from '@capacitor/browser'
import { Keyboard } from '@capacitor/keyboard'
import { CapacitorBarcodeScanner, CapacitorBarcodeScannerTypeHint } from '@capacitor/barcode-scanner'
import { Preferences } from '@capacitor/preferences'
import { SplashScreen } from '@capacitor/splash-screen'
import { withHut, withoutHut, type Hut } from './huts.ts'

const INSTANCE = 'instance'
const HUTS = 'huts'
const LAST_LINK = 'last-link'

export type { Hut } from './huts.ts'
export const LAUNCHER = 'capacitor://localhost'

export function isPhone(): boolean {
  return Capacitor.isNativePlatform()
}

if (isPhone()) {
  clickOnTap()
  document.documentElement.dataset.native = ''
  document.addEventListener('dragstart', (event) => event.preventDefault())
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
    if (!link || link.origin === location.origin) return
    event.preventDefault()
    void Browser.open({ url: link.href, presentationStyle: 'popover' })
  })
}

function keyboard(height: number) {
  const root = document.documentElement
  root.style.setProperty('--kb', `${height}px`)
  root.toggleAttribute('data-keyboard', height > 0)
  const field = document.activeElement
  if (!height || !(field instanceof HTMLElement) || !field.matches('input, textarea')) return
  setTimeout(() => {
    const sheet = field.closest<HTMLElement>('[role=dialog]')
    if (sheet) sheet.scrollTop = sheet.scrollHeight
    field.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, 320)
}

export function signInUrl(text: string): URL | undefined {
  const url = URL.canParse(text) ? new URL(text) : undefined
  if (!url || !['https:', 'http:'].includes(url.protocol) || !/^\/api\/phone-sign-ins\/[\w-]+$/.test(url.pathname)) return undefined
  return url
}

export async function scan(): Promise<string | undefined> {
  const { ScanResult } = await CapacitorBarcodeScanner.scanBarcode({ hint: CapacitorBarcodeScannerTypeHint.QR_CODE })
  return ScanResult || undefined
}

let signingIn = ''

export async function signIn(url: URL): Promise<void> {
  if (signingIn === url.href) return
  signingIn = url.href
  location.href = url.href
}

export function openInstance(origin: string): void {
  location.href = `${origin}/login?password`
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

export async function openHut(origin: string): Promise<void> {
  shell()?.postMessage(`opening:\n${origin}`)
  const huts = await savedHuts()
  const name = huts.find((each) => each.origin === origin)?.name
  const shared = huts.filter((each) => each.name === name).length > 1
  shell()?.postMessage(`opening:${name ? `${name}${shared ? ` (${new URL(origin).hostname})` : ''}` : new URL(origin).host}\n${origin}`)
  await Preferences.set({ key: INSTANCE, value: origin })
  location.href = `${origin}/`
}

export function coverLoad(): void {
  shell()?.postMessage('opening:')
}

export function addHut(): void {
  navigate(`/add-hut?add=${encodeURIComponent(location.origin)}`)
}

export async function leaveHut(origin: string): Promise<void> {
  const left = withoutHut({ huts: await savedHuts(), origin })
  await Preferences.set({ key: HUTS, value: JSON.stringify(left) })
  const next = left[0]
  if (next) return openHut(next.origin)
  return forgetInstance()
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

export function shown(): void {
  if (isPhone()) requestAnimationFrame(() => { shell()?.postMessage('shown'); void SplashScreen.hide({ fadeOutDuration: 0 }) })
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
  const release = () => { clearTimeout(hold); hold = undefined }
  document.addEventListener('pointerdown', (event) => {
    release()
    held = false
    down = event.pointerType === 'touch' && event.isPrimary ? { x: event.clientX, y: event.clientY, at: event.timeStamp, id: event.pointerId } : undefined
    const target = event.target instanceof Element ? event.target : undefined
    if (down && target && !target.closest(FIELD)) hold = setTimeout(() => {
      held = true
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
    const at = event.isTrusted ? echoOf({ sent, x: event.clientX, y: event.clientY, now: Date.now() }) : -1
    if (at < 0) return
    if (event.type === 'click') sent = sent.filter((_, index) => index !== at)
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  for (const type of ['mousedown', 'mouseup', 'click'] as const) document.addEventListener(type, echo, true)
}

const COMMIT_WAIT_MS = 300

export function commitTyping(): Promise<void> {
  const bridge = shell()
  if (!bridge) return Promise.resolve()
  return new Promise((resolve) => {
    const done = () => { removeEventListener('openhut:committed', done); resolve() }
    addEventListener('openhut:committed', done)
    setTimeout(done, COMMIT_WAIT_MS)
    bridge.postMessage('commit')
  })
}
