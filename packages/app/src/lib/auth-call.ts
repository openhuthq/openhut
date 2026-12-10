export async function authCall<T = unknown>(path: string, body?: object): Promise<T> {
  const res = await fetch(`/api/auth${path}`, { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) })
  const data = await res.json().catch(() => ({})) as T & { message?: string }
  if (!res.ok) throw new Error(data.message ?? 'That didn’t work. Try again.')
  return data
}
