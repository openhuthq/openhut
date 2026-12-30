let first: string | undefined
let stale = false

export const STALE_MESSAGE = 'OpenHut updated. Reload the page to keep going.'

// A file the browser keeps still says which build sent it, however long ago that was.
export function noteBuild(headers: Headers): boolean {
  const build = headers.get('x-openhut-build')
  if (!build || stale || headers.get('cache-control')?.includes('immutable')) return false
  first ??= build
  stale = build !== first
  return stale
}

export const isStale = (): boolean => stale
