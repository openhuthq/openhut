import type { FastifyReply, FastifyRequest } from 'fastify'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import * as z from 'zod/mini'
import { config } from '../platform/config.ts'
import { HttpError } from '../platform/http-error.ts'
import { clientOf, rateLimit, requireUnder } from '../platform/rate-limit.ts'
import { auth, authBase, authPath, DOMAIN_DENIED } from './auth.ts'
import { headersOf } from './identity.ts'

const SKIP = new Set(['content-length', 'content-encoding', 'transfer-encoding', 'connection', 'set-cookie'])

export const authController: FastifyPluginAsyncZod = async (app) => {
  app.all('/api/auth/*', async (req, reply) => {
    const path = req.url.replace(/^.*?\/api\/auth/, '/api/auth')
    const email = String((req.body as { email?: unknown } | undefined)?.email ?? '').toLowerCase()
    if (path.startsWith('/api/auth/sign-in/magic-link')) rateLimit({ keys: [`link:${clientOf(req)}`, `link:${email}`], max: 5 })
    if (path.startsWith('/api/auth/email-otp/send-verification-otp')) rateLimit({ keys: [`code:${clientOf(req)}`, `code:${email}`], max: 5 })
    if (path.startsWith('/api/auth/sign-in/email-otp')) rateLimit({ keys: [`otp:${clientOf(req)}`], max: 30 })
    if (path.startsWith('/api/auth/two-factor/verify')) rateLimit({ keys: [`2fa:${clientOf(req)}`], max: 30 })
    if (path.startsWith('/api/auth/magic-link/verify')) return sendOrLogin({ reply, res: await call({ req, path }) })
    if (path.split('?')[0] !== '/api/auth/sign-in/email') return send({ reply, res: await call({ req, path }) })
    const keys = [`login:${clientOf(req)}`, `login:${email}`]
    requireUnder({ keys, max: 10 })
    const res = await call({ req, path })
    if (!res.ok) rateLimit({ keys, max: Infinity })
    return send({ reply, res })
  })

  app.get(config.cloud ? '/auth/google' : '/api/google-sign-in', { schema: { querystring: z.object({ to: z.optional(z.string()) }) } }, async (req, reply) => {
    const failed = config.cloud ? '/?error=google' : authPath('/login?error=google')
    const res = await call({ req, path: '/api/auth/sign-in/social', method: 'POST', body: { provider: 'google', callbackURL: authPath(safeReturn(req.query.to)), errorCallbackURL: failed, disableRedirect: true } })
    const started = await res.json().catch(() => ({})) as { url?: string }
    if (!started.url) throw new HttpError(409, 'Sign in with Google is off here.')
    for (const cookie of res.headers.getSetCookie()) reply.header('set-cookie', cookie)
    return reply.redirect(started.url)
  })

  app.get(config.cloud ? '/auth/google/callback' : '/api/google-sign-in/callback', async (req, reply) =>
    sendOrLogin({ reply, res: await call({ req, path: `/api/auth/callback/google${req.url.slice(req.url.indexOf('?'))}` }) }))
}

async function call({ req, path, method = req.method, body = req.body }: { req: FastifyRequest; path: string; method?: string; body?: unknown }): Promise<Response> {
  const headers = headersOf(req)
  headers.delete('content-length')
  headers.delete('authorization')
  if (method !== 'GET' && method !== 'HEAD') headers.set('content-type', 'application/json')
  if (!headers.has('origin') && method === 'POST' && path.endsWith('/sign-in/social')) headers.set('origin', new URL(authBase()).origin)
  const url = new URL(authBase())
  return auth().handler(new Request(`${url.origin}${config.cloud ? '' : url.pathname.replace(/\/$/, '')}${path}`, {
    method, headers, body: method === 'GET' || method === 'HEAD' ? undefined : JSON.stringify(body ?? {}),
  }))
}

async function send({ reply, res }: { reply: FastifyReply; res: Response }): Promise<FastifyReply> {
  reply.status(res.status)
  res.headers.forEach((value, name) => { if (!SKIP.has(name)) reply.header(name, value) })
  for (const cookie of res.headers.getSetCookie()) reply.header('set-cookie', cookie)
  return reply.send(Buffer.from(await res.arrayBuffer()))
}

async function sendOrLogin({ reply, res }: { reply: FastifyReply; res: Response }): Promise<FastifyReply> {
  if (config.cloud || res.status !== 403) return send({ reply, res })
  const { message } = await res.json().catch(() => ({})) as { message?: string }
  return reply.redirect(authPath(`/login?error=${message === DOMAIN_DENIED ? 'domain' : 'team'}`))
}

const safeReturn = (to: string | undefined): string => to && /^\/(?![/\\])[^\s\\]*$/.test(to) && to.length < 500 ? to : '/'
