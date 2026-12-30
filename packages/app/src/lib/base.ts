import { movedPath } from '@openhut/common/moved-path.ts'

export const BASE = typeof document !== 'undefined' && document.querySelector('base') ? new URL(document.baseURI).pathname.replace(/\/+$/, '') : ''

export function joinBase({ path, base }: { path: string; base: string }): string {
  if (!base || !path.startsWith('/') || path.startsWith('//') || path === base || path.startsWith(`${base}/`)) return path
  return `${base}${path}`
}

export function stripBase({ path, base }: { path: string; base: string }): string | undefined {
  if (!base) return path
  if (path === base) return '/'
  return path.startsWith(`${base}/`) ? path.slice(base.length) : undefined
}

export function withBase(path: string): string {
  return joinBase({ path, base: BASE })
}

export function withoutBase(path: string): string {
  return stripBase({ path, base: BASE }) ?? path
}

export function sameHut({ url, here, base }: { url: string; here: string; base: string }): boolean {
  if (!URL.canParse(url)) return false
  const at = new URL(url)
  return at.origin === new URL(here).origin && at.pathname.replace(/\/+$/, '') === base
}

export function hutPage({ url, here, base }: { url: string; here: string; base: string }): boolean {
  if (!URL.canParse(url, here)) return false
  const at = new URL(url, here)
  return at.origin === new URL(here).origin && !!movedPath(stripBase({ path: at.pathname, base }) ?? '').match(/^\/((bots|apps|inbox|connections|settings)(\/|$)|$)/)
}

// Phone: a link leaving this hut, or asking for a new window, opens in the in-app browser sheet, not Safari.
export function inSheet({ url, target, here }: { url: string; target: string; here: string }): boolean {
  if (!URL.canParse(url, here)) return false
  return new URL(url, here).origin !== new URL(here).origin || target === '_blank'
}
