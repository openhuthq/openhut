import { openhut } from '@/lib/openhut'

export async function authCall<T = unknown>(path: string, body?: object): Promise<T> {
  const init: RequestInit = body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}
  const res = await openhut.fetch({ path: `/api/auth${path}`, init })
  const data = await res.json().catch(() => ({})) as T & { message?: string }
  if (!res.ok) throw new Error(data.message ?? 'That didn’t work. Try again.')
  return data
}
