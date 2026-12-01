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
  const TAP_MS = 500
  const WAIT_MS = 80
  let down: { x: number; y: number; at: number; target: Element | null } | undefined
  let owed: { timer: ReturnType<typeof setTimeout>; fire: () => void } | undefined
  let sent: { target: Element; until: number } | undefined
  const settle = () => {
    if (!owed) return
    clearTimeout(owed.timer)
    const { fire } = owed
    owed = undefined
    fire()
  }
  document.addEventListener('pointerdown', (event) => {
    settle()
    if (event.pointerType === 'touch') down = { x: event.clientX, y: event.clientY, at: event.timeStamp, target: event.target instanceof Element ? event.target : null }
  }, true)
  document.addEventListener('pointerup', (event) => {
    const start = down
    down = undefined
    if (!start || event.pointerType !== 'touch' || event.timeStamp - start.at > TAP_MS || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10) return
    const target = start.target?.isConnected ? start.target : document.elementFromPoint(event.clientX, event.clientY)
    if (!target || target.closest('input, textarea, select, [contenteditable]')) return
    const fire = () => {
      sent = { target, until: Date.now() + 1000 }
      target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: event.clientX, clientY: event.clientY, view: window }))
    }
    owed = { timer: setTimeout(() => { owed = undefined; fire() }, WAIT_MS), fire }
  }, true)
  document.addEventListener('click', (event) => {
    if (event.isTrusted && owed) {
      clearTimeout(owed.timer)
      owed = undefined
    }
    const target = event.target instanceof Element ? event.target : null
    const stale = !!target?.closest('[data-ending-style]')
    const repeat = event.isTrusted && !!sent && Date.now() < sent.until && !!target && sent.target.contains(target)
    if (event.isTrusted) sent = undefined
    if (!stale && !repeat) return
    event.preventDefault()
    event.stopImmediatePropagation()
  }, true)
}
