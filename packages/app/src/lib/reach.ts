const PING_MS = 3000

// ponytail: an opaque no-cors fetch only tells whether a hut answered at all; one that answers 500 looks fine until opened.
export function reachable(origin: string): Promise<boolean> {
  return fetch(`${origin}/`, { mode: 'no-cors', cache: 'no-store', signal: AbortSignal.timeout(PING_MS) }).then(() => true, () => false)
}
