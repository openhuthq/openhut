import type { FastifyReply, FastifyRequest } from 'fastify'
import * as z from 'zod/mini'
import { publicAddress } from '../platform/address.ts'
import { config } from '../platform/config.ts'
import { HttpError } from '../platform/http-error.ts'
import { orgScope } from '../platform/org-scope.ts'
import { clientOf, normalizeEmail, rateLimit, requireUnder, tokenKey } from '../platform/rate-limit.ts'
import { defineController, RateLimits, securityAccess } from '../platform/security-access.ts'
import { auth, authBase, authPath, DOMAIN_DENIED } from './auth.ts'
import { headersOf } from './identity.ts'

const FORM = 'application/x-www-form-urlencoded'
const SKIP = new Set(['content-length', 'content-encoding', 'transfer-encoding', 'connection', 'set-cookie'])
const OTP_SEND_PATHS = new Set(['/api/auth/email-otp/send-verification-otp', '/api/auth/email-otp/forget-password', '/api/auth/forget-password/email-otp', '/api/auth/forget-password', '/api/auth/request-password-reset'])
const OTP_VERIFY_PATHS = new Set(['/api/auth/sign-in/email-otp', '/api/auth/email-otp/verify-email', '/api/auth/email-otp/check-verification-otp', '/api/auth/email-otp/reset-password', '/api/auth/reset-password'])
const TWO_FACTOR_MANAGE_PATHS = new Set(['/api/auth/two-factor/enable', '/api/auth/two-factor/disable', '/api/auth/two-factor/generate-backup-codes', '/api/auth/change-password'])

const Short = z.string().check(z.maxLength(200))
const Registration = z.object({
  client_name: z.optional(Short), redirect_uris: z.array(z.string().check(z.maxLength(2000))).check(z.minLength(1), z.maxLength(10)), application_type: z.optional(Short), token_endpoint_auth_method: z.optional(Short),
  grant_types: z.optional(z.array(Short).check(z.maxLength(10))), response_types: z.optional(z.array(Short).check(z.maxLength(10))), scope: z.optional(Short),
})

export const authController = defineController(async (app) => {
  app.addContentTypeParser(FORM, { parseAs: 'string' }, (_req, body, done) => done(null, body))

  app.get('/api/auth/allow-app', { config: { security: securityAccess.public(RateLimits.authSignIn) } }, async (req, reply) => {
    const search = req.url.slice(req.url.indexOf('?'))
    const asked = new URLSearchParams(search).get('resource') ?? ''
    const { org = orgScope.maybe(), url } = orgScope.split(asked.startsWith(`${authBase()}/`) ? asked.slice(authBase().length) : '')
    if (!org || url !== '/mcp') throw new HttpError(400, 'This app didn’t say which OpenHut it wants. Remove it there and add it again.')
    return reply.redirect(`${orgScope.run(org, publicAddress)}/allow-app${search}`)
  })

  app.all('/api/auth/*', { config: { security: securityAccess.public(RateLimits.authSignIn) } }, async (req, reply) => {
    const path = req.url.replace(/^.*?\/api\/auth/, '/api/auth')
    const clean = path.split('?')[0]!.replace(/\/+$/, '').toLowerCase()
    if (typeof req.body === 'string' && !clean.startsWith('/api/auth/oauth2/')) throw new HttpError(415, 'Send this as JSON.')
    const email = normalizeEmail((req.body as { email?: unknown } | undefined)?.email)
    const ip = clientOf(req)
    const cookieTag = cookieBucket(req)
    if (clean === '/api/auth/sign-in/magic-link') rateLimit({ keys: [`link:${ip}`, ...email ? [`link:${email}`] : []], max: 5 })
    if (clean === '/api/auth/oauth2/register') {
      rateLimit({ keys: [`mcp-register:${ip}`], max: 20 })
      return send({ reply, res: await call({ req, path, body: registration(req.body) }) })
    }
    if (clean === '/api/auth/magic-link/verify') rateLimit({ keys: [`link-verify:${ip}`], max: 20 })
    if (OTP_SEND_PATHS.has(clean)) rateLimit({ keys: [`code:${ip}`, ...email ? [`code:${email}`] : []], max: 5 })
    if (OTP_VERIFY_PATHS.has(clean)) rateLimit({ keys: [`otp:${ip}`, ...email ? [`otp:email:${email}`] : []], max: 15 })
    if (clean === '/api/auth/two-factor/send-otp') rateLimit({ keys: [`2fa-send:${ip}`, ...cookieTag ? [`2fa-send:${cookieTag}`] : []], max: 3 })
    if (clean.startsWith('/api/auth/two-factor/verify')) rateLimit({ keys: [`2fa:${ip}`, ...cookieTag ? [`2fa:${cookieTag}`] : []], max: 15 })
    if (TWO_FACTOR_MANAGE_PATHS.has(clean)) rateLimit({ keys: [`2fa-manage:${ip}`, ...cookieTag ? [`2fa-manage:${cookieTag}`] : []], max: 10 })
    if (clean === '/api/auth/magic-link/verify') return sendOrLogin({ reply, res: await call({ req, path }) })
    if (clean !== '/api/auth/sign-in/email') return send({ reply, res: await call({ req, path }) })
    const keys = [`login:${ip}`, ...email ? [`login:${email}`] : []]
    requireUnder({ keys, max: 10 })
    const res = await call({ req, path })
    if (!res.ok) rateLimit({ keys, max: Infinity })
    return send({ reply, res })
  })

  app.get(config.cloud ? '/auth/google' : '/api/google-sign-in', { config: { security: securityAccess.public(RateLimits.oauthCallback) }, schema: { querystring: z.object({ to: z.optional(z.string()) }) } }, async (req, reply) => {
    const failed = config.cloud ? '/?error=google' : authPath('/login?error=google')
    const res = await call({ req, path: '/api/auth/sign-in/social', method: 'POST', body: { provider: 'google', callbackURL: authPath(safeReturn(req.query.to)), errorCallbackURL: failed, disableRedirect: true } })
    const started = await res.json().catch(() => ({})) as { url?: string }
    if (!started.url) throw new HttpError(409, 'Sign in with Google is off here.')
    for (const cookie of res.headers.getSetCookie()) reply.header('set-cookie', cookie)
    return reply.redirect(started.url)
  })

  app.get(config.cloud ? '/auth/google/callback' : '/api/google-sign-in/callback', { config: { security: securityAccess.public(RateLimits.oauthCallback) } }, async (req, reply) =>
    sendOrLogin({ reply, res: await call({ req, path: `/api/auth/callback/google${req.url.slice(req.url.indexOf('?'))}` }) }))
})

function registration(body: unknown): z.infer<typeof Registration> {
  const asked = Registration.safeParse(body)
  if (!asked.success) throw new HttpError(400, 'That app’s registration isn’t valid.')
  const website = asked.data.redirect_uris.every((address) => address.startsWith('https://'))
  return { application_type: website ? 'web' : 'native', ...asked.data }
}

function cookieBucket(req: FastifyRequest): string | undefined {
  const raw = req.headers.cookie ?? ''
  const match = /(?:two_factor|session_token)=([^;]+)/.exec(raw)
  return match?.[1] ? tokenKey(match[1]) : undefined
}

async function call({ req, path, method = req.method, body = req.body }: { req: FastifyRequest; path: string; method?: string; body?: unknown }): Promise<Response> {
  const headers = headersOf(req)
  headers.delete('content-length')
  if (!headers.get('authorization')?.startsWith('Basic ')) headers.delete('authorization')
  const form = typeof body === 'string'
  if (method !== 'GET' && method !== 'HEAD') headers.set('content-type', form ? FORM : 'application/json')
  if (!headers.has('origin') && method === 'POST' && path.endsWith('/sign-in/social')) headers.set('origin', new URL(authBase()).origin)
  const url = new URL(authBase())
  return auth().handler(new Request(`${url.origin}${config.cloud ? '' : url.pathname.replace(/\/$/, '')}${path}`, {
    method, headers, body: method === 'GET' || method === 'HEAD' ? undefined : form ? body : JSON.stringify(body ?? {}),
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
