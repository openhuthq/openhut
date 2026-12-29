import { useLayoutEffect, useSyncExternalStore } from 'react'
import { isStale } from './build.ts'
import { BASE, stripBase, withBase, withoutBase } from './base.ts'

const MOVED = 'openhut:navigate'

export const movedPath = (path: string): string => path
  .replace(/^\/agents(?=[/?#]|$)/, '/bots')
  .replace(/^\/(?:work|tasks)(?=[?#]|$)/, '/apps')
  .replace(/^(\/settings|\/bots\/[^/?#]+(?:\/setup)?)\/apps(?=[/?#]|$)/, '$1/connections')
  .replace(/([?&]open=)(?:(add-)app|apps)(?=%3A|[:&#]|$)/i, (_, open: string, add?: string) => add ? `${open}add-connection` : `${open}connections`)

// history.back() lands later, so what comes after closing a window waits for it.
let closing = false
const landed = (run: () => void) => addEventListener('popstate', run, { once: true })
function back() {
  closing = true
  landed(() => { closing = false })
  history.back()
}

export function navigate(next: string, replace = false) {
  if (closing) return landed(() => navigate(next, replace))
  const to = movedPath(next)
  const at = withBase(to)
  if (isStale()) return location.assign(at)
  const path = withoutBase(location.pathname)
  if (replace || at === location.pathname + location.search + location.hash) history.replaceState(history.state, '', at)
  else history.pushState({ from: path + location.search }, '', at)
  dispatchEvent(new Event(MOVED))
}

export function leave(fallback: string) {
  if (closing) return landed(() => leave(fallback))
  const from = (history.state as { from?: unknown } | null)?.from
  if (typeof from === 'string') back()
  else navigate(fallback)
}

export function cameFrom(prefix: string): boolean {
  const from = (history.state as { from?: unknown } | null)?.from
  return typeof from === 'string' && from.startsWith(prefix)
}

export function usePath() {
  return useSyncExternalStore(subscribe, () => withoutBase(location.pathname))
}

export function useSearch() {
  return useSyncExternalStore(subscribe, () => location.search)
}

export function useOpen() {
  return new URLSearchParams(useSearch()).get('open')
}

const opened = (search: string) => /[?&]open=/.test(search)

// Opens a window over this page, or swaps the one that is open. The browser's Back closes it, and closing it leaves nothing behind.
export function open(name?: string) {
  if (closing) return landed(() => open(name))
  const from = (history.state as { from?: unknown } | null)?.from
  const under = typeof from === 'string' && !opened(from) && from.split('?')[0] === withoutBase(location.pathname)
  if (name || !opened(location.search) || !under) return navigate(withOpen(name), !name || opened(location.search))
  back()
}

export function underneath(run: () => void) {
  open()
  if (closing) landed(run)
  else run()
}

function withOpen(name?: string): string {
  const path = withoutBase(location.pathname)
  const app = new URLSearchParams(location.search).get('app')
  const query = new URLSearchParams({ ...app && { app }, ...name && { open: name } }).toString()
  return query ? `${path}?${query}` : path
}

export function Redirect({ to }: { to: string }) {
  useLayoutEffect(() => navigate(to, true), [to])
  return null
}

export function inAppPath({ href, target, download, here, base = '' }: { href: string; target: string; download: boolean; here: string; base?: string }): string | undefined {
  if (!href || target || download) return undefined
  const url = new URL(href, here)
  const now = new URL(here)
  const path = stripBase({ path: url.pathname, base })
  if (url.protocol !== now.protocol || url.host !== now.host || path === undefined || path.startsWith('/api/')) return undefined
  if (url.hash && url.pathname === now.pathname && url.search === now.search) return undefined
  return `${path}${url.search}${url.hash}`
}

function subscribe(listener: () => void) {
  addEventListener('popstate', listener)
  addEventListener(MOVED, listener)
  return () => {
    removeEventListener('popstate', listener)
    removeEventListener(MOVED, listener)
  }
}

function follow(event: MouseEvent) {
  const link = event.target instanceof Element ? event.target.closest('a') : null
  if (!link || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  const to = inAppPath({ href: link.getAttribute('href') ?? '', target: link.target, download: link.hasAttribute('download'), here: location.href, base: BASE })
  if (!to) return
  event.preventDefault()
  navigate(to, opened(to) && opened(location.search) && to.split('?')[0] === withoutBase(location.pathname))
}

function rebase(event: Event) {
  const link = event.target instanceof Element ? event.target.closest('a') : null
  const href = link?.getAttribute('href')
  if (link && href && withBase(href) !== href) link.setAttribute('href', withBase(href))
}

if (typeof document !== 'undefined') {
  const path = withoutBase(location.pathname) + location.search
  if (movedPath(path) !== path) history.replaceState(history.state, '', withBase(movedPath(path)) + location.hash)
  document.addEventListener('click', follow)
  if (BASE) for (const name of ['pointerover', 'pointerdown', 'focusin', 'contextmenu']) document.addEventListener(name, rebase, true)
}
