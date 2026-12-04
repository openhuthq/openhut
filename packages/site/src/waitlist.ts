// The waitlist form on openhut.dev: each signup is posted to a private Discord channel (WAITLIST_WEBHOOK, a Worker secret).
// ponytail: Discord is the only copy, so a failed post is an error the visitor can retry. Store them (D1) if the list grows.
type RateLimit = { limit: (x: { key: string }) => Promise<{ success: boolean }> }
export type WaitlistEnv = { WAITLIST_WEBHOOK?: string; WAITLIST_LIMIT?: RateLimit }

const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>.]+$/

export async function joinWaitlist({ request, env }: { request: Request; env: WaitlistEnv }): Promise<Response> {
  if (!env.WAITLIST_WEBHOOK) return failure(503, 'The waitlist is closed right now.')
  const allowed = await env.WAITLIST_LIMIT?.limit({ key: request.headers.get('cf-connecting-ip') ?? 'unknown' })
  if (allowed && !allowed.success) return failure(429, 'Too many tries. Wait a minute and try again.')
  if (Number(request.headers.get('content-length') ?? 0) > 2000) return failure(413, 'That is too long.')
  const form = await request.formData().catch(() => undefined)
  const email = String(form?.get('email') ?? '').trim()
  if (email.length > 254 || !EMAIL.test(email)) return failure(400, 'Enter a valid email address.')
  const from = String(form?.get('location') ?? '').replace(/[^a-z0-9-]/g, '').slice(0, 60) || 'unknown'
  const posted = await fetch(env.WAITLIST_WEBHOOK, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      allowed_mentions: { parse: [] },
      embeds: [{ author: { name: email }, title: 'Joined the OpenHut waitlist', color: 0xf7c948, fields: [{ name: 'From', value: from }], timestamp: new Date().toISOString() }],
    }),
  }).catch(() => undefined)
  if (!posted?.ok) {
    console.error('waitlist: Discord refused a signup', posted?.status)
    return failure(502, "That didn't go through. Try again in a minute.")
  }
  return Response.json({ ok: true }, { status: 201 })
}

function failure(status: number, message: string): Response {
  return Response.json({ error: { type: 'invalid_request_error', message } }, { status })
}
