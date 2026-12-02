import { blocks, isTap, opened, settling } from '@/lib/taps'
import { Capacitor } from '@capacitor/core'
import { App } from '@capacitor/app'
import { Browser } from '@capacitor/browser'
import { Keyboard } from '@capacitor/keyboard'
import { CapacitorBarcodeScanner, CapacitorBarcodeScannerTypeHint } from '@capacitor/barcode-scanner'
import { Preferences } from '@capacitor/preferences'
import { SplashScreen } from '@capacitor/splash-screen'

const INSTANCE = 'instance'
const LAST_LINK = 'last-link'
export const LAUNCHER = 'capacitor://localhost'

export function isPhone(): boolean {
  return Capacitor.isNativePlatform()
}

if (isPhone()) {
  keepTaps()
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
  await Preferences.set({ key: INSTANCE, value: url.origin })
  location.href = url.href
}

export async function openInstance(origin: string): Promise<void> {
  await Preferences.set({ key: INSTANCE, value: origin })
  location.href = `${origin}/login?password`
}

export async function savedInstance(): Promise<string | undefined> {
  return (await Preferences.get({ key: INSTANCE })).value ?? undefined
}

export async function forgetInstance(): Promise<void> {
  await Preferences.remove({ key: INSTANCE })
  location.replace(`${LAUNCHER}/?scan`)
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
  if (isPhone()) requestAnimationFrame(() => void SplashScreen.hide({ fadeOutDuration: 200 }))
}

function keepTaps() {
  const WAIT_MS = 80
  const SETTLE_MS = 500
  const FIELD = 'input, textarea, select, [contenteditable]'
  const SURFACES = '[role=dialog], [role=alertdialog], [role=menu], [role=listbox]'
  let down: { x: number; y: number; at: number; target: Element | null; surfaces: number } | undefined
  let owed: { timer: ReturnType<typeof setTimeout>; pressed: boolean; fire: (pressed: boolean) => void } | undefined
  let held = false
  let pending = 0
  let queue: Promise<unknown> = Promise.resolve()
  const surfaces = () => document.querySelectorAll(SURFACES).length
  const frames = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  const quiet = () => {
    const moving = settling(document.getAnimations())
    return moving.length ? Promise.race([Promise.all(moving.map((animation) => animation.finished.catch(() => undefined))), new Promise((resolve) => setTimeout(resolve, SETTLE_MS))]) : undefined
  }
  let sent: { target: Element; until: number } | undefined
  const fire = ({ target, x, y, pressed = false }: { target: Element; x: number; y: number; pressed?: boolean }) => {
    sent = { target, until: Date.now() + 1000 }
    for (const type of pressed ? ['click'] : ['mousedown', 'mouseup', 'click']) target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, view: window, detail: 1 }))
  }
  const settle = () => {
    if (!owed) return
    clearTimeout(owed.timer)
    const { fire, pressed } = owed
    owed = undefined
    fire(pressed)
  }
  document.addEventListener('pointerdown', (event) => {
    settle()
    if (event.pointerType === 'touch') down = { x: event.clientX, y: event.clientY, at: event.timeStamp, target: event.target instanceof Element ? event.target : null, surfaces: surfaces() }
  }, true)
  document.addEventListener('pointerup', (event) => {
    const start = down
    down = undefined
    const { clientX: x, clientY: y } = event
    if (!start || event.pointerType !== 'touch' || !isTap({ down: start, up: { x, y, at: event.timeStamp } })) return
    if (pending || settling(document.getAnimations()).length) {
      pending += 1
      held = true
      queue = queue.then(quiet).then(frames).then(quiet).then(() => {
        pending -= 1
        held = pending > 0
        const target = document.elementFromPoint(x, y)
        const field = target?.closest<HTMLElement>(FIELD)
        if (field) field.focus()
        else if (target) fire({ target, x, y })
      })
      return
    }
    const before = start.surfaces
    const target = start.target?.isConnected ? start.target : document.elementFromPoint(x, y)
    if (!target || target.closest(FIELD)) return
    const pay = (pressed: boolean) => {
      const now = opened({ before, after: surfaces() }) ? document.elementFromPoint(x, y) : target
      if (now) fire({ target: now, x, y, pressed: pressed && now === target })
    }
    owed = { timer: setTimeout(() => { const pressed = owed?.pressed ?? false; owed = undefined; pay(pressed) }, WAIT_MS), pressed: false, fire: pay }
  }, true)
  const guard = (event: Event) => {
    const trusted = event.isTrusted
    if (blocks({ trusted, held, type: event.type, stale: false, repeat: false })) {
      event.preventDefault()
      event.stopImmediatePropagation()
      return
    }
    const target = event.target instanceof Element ? event.target : null
    const repeat = trusted && !!sent && Date.now() < sent.until && !!target && sent.target.contains(target)
    if (trusted && owed && event.type === 'mousedown') owed.pressed = true
    if (trusted && event.type === 'click') {
      if (owed) clearTimeout(owed.timer)
      owed = undefined
      sent = undefined
    }
    if (!blocks({ trusted, held, type: event.type, stale: !!target?.closest('[data-ending-style]'), repeat })) return
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  document.addEventListener('mousedown', guard, true)
  document.addEventListener('click', guard, true)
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

export function onCameraAllowed(handler: () => void): () => void {
  const listen = (event: Event) => { if ((event as CustomEvent<string>).detail === 'allowed') handler() }
  window.addEventListener('openhut:camera', listen)
  return () => window.removeEventListener('openhut:camera', listen)
}
