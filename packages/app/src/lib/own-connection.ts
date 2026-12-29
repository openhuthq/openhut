import { Pass, PASS_HEADER } from '@openhut/common/team/pass.ts'

const LARGE = 64 << 10

// The browser's long-lived connection to Cloudflare can stop taking bodies over 128 KB. A request without cookies gets a connection of its own, and the pass says whose it is.
export async function onOwnConnection({ path, init, send }: { path: string; init: RequestInit; send: (path: string, init: RequestInit) => Promise<Response> }): Promise<RequestInit> {
  if (!(init.body instanceof Blob) || init.body.size < LARGE) return init
  const response = await send('/api/passes', { method: 'POST', body: JSON.stringify({ path }), headers: { 'content-type': 'application/json' }, signal: init.signal })
  const made = response.ok ? Pass.safeParse(await response.json().catch(() => null)) : undefined
  if (!made?.success) return init
  const headers = new Headers(init.headers)
  headers.set(PASS_HEADER, made.data.pass)
  return { ...init, credentials: 'omit', headers }
}
