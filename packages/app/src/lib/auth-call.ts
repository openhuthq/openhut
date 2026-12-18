import { openhut } from '@/lib/openhut'

const CODE_ERRORS: Record<string, string> = {
  INVALID_OTP: 'That code didn’t work. Enter the latest code from your email or request a new one.',
  OTP_EXPIRED: 'That code expired. Request a new one.',
  TOO_MANY_ATTEMPTS: 'Too many tries. Request a new code.',
}

export async function authCall<T = unknown>(path: string, body?: object): Promise<T> {
  const init: RequestInit = body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}
  const res = await openhut.fetch({ path: `/api/auth${path}`, init })
  const data = await res.json().catch(() => ({})) as T & { code?: string; message?: string; error?: { message?: string } }
  if (!res.ok) {
    const codeError = path === '/sign-in/email-otp' && data.code ? CODE_ERRORS[data.code] : undefined
    throw new Error(codeError ?? data.error?.message ?? data.message ?? 'That didn’t work. Try again.')
  }
  return data
}
