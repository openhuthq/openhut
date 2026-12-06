const injected: unknown = typeof window === 'undefined' ? undefined : Reflect.get(window, '__BASE__')

export const BASE = typeof injected === 'string' ? injected.replace(/\/+$/, '') : ''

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
