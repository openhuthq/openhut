import { createPrivateKey, createPublicKey, generateKeyPairSync, randomUUID, sign, type KeyObject } from 'node:crypto'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { config, COOKIE } from './config.ts'
import { db } from './db.ts'
import { deps } from './deps.ts'
import { orgs } from './orgs.ts'
import { random, same, seal, sha256, unseal } from './secrets.ts'

const SESSION_MS = 30 * 24 * 3_600_000
const CODE_MS = 60_000
const TOKEN_S = 300
const STATE = 'oh_cloud_state'
const b64 = (data: string | Buffer) => Buffer.from(data).toString('base64url')

export function cookiesOf(header: string | undefined): Map<string, string> {
  const out = new Map<string, string>()
  for (const part of (header ?? '').split(';')) {
    const at = part.indexOf('=')
    if (at > 0) out.set(part.slice(0, at).trim(), decodeURIComponent(part.slice(at + 1).trim()))
  }
  return out
}

export function withoutCookie({ header, name }: { header: string | undefined; name: string }): string | undefined {
  const kept = (header ?? '').split(';').map((part) => part.trim()).filter((part) => part && !part.startsWith(`${name}=`))
  return kept.length ? kept.join('; ') : undefined
}

const secure = () => config.url.startsWith('https:')
function setCookie({ reply, name, value, maxAge }: { reply: FastifyReply; name: string; value: string; maxAge: number }) {
  const parts = [`${name}=${encodeURIComponent(value)}`, 'Path=/', `Max-Age=${maxAge}`, 'HttpOnly', 'SameSite=Lax']
  if (secure()) parts.push('Secure')
  reply.header('set-cookie', parts.join('; '))
}

export async function personOf(cookieHeader: string | undefined) {
  const token = cookiesOf(cookieHeader).get(COOKIE)
  if (!token) return undefined
  return db.selectFrom('session').innerJoin('person', 'person.id', 'session.person_id').selectAll('person')
    .where('session.token_hash', '=', sha256(token)).where('session.expires_at', '>', deps.now()).executeTakeFirst()
}

export async function signIn({ email, name, sub }: { email: string; name: string | null; sub: string | null }): Promise<string> {
  const lower = email.toLowerCase()
  const found = await db.selectFrom('person').select('id').where((eb) => sub ? eb.or([eb('google_sub', '=', sub), eb('email', '=', lower)]) : eb('email', '=', lower)).executeTakeFirst()
  const id = found?.id ?? randomUUID()
  if (found) await db.updateTable('person').set({ email: lower, name, google_sub: sub }).where('id', '=', id).execute()
  else await db.insertInto('person').values({ id, email: lower, name, google_sub: sub }).execute()
  const token = random()
  await db.insertInto('session').values({ token_hash: sha256(token), person_id: id, expires_at: new Date(deps.now().getTime() + SESSION_MS) }).execute()
  return token
}

export function safeReturn(to: unknown): string {
  if (typeof to !== 'string' || !to) return '/'
  if (to.startsWith('/') && !to.startsWith('//') && !to.startsWith('/\\')) return to
  return to.startsWith(`${config.url}/`) ? to : '/'
}

let signing: { kid: string; key: KeyObject } | undefined
async function signingKey() {
  if (signing) return signing
  const row = await db.selectFrom('signing_key').selectAll().orderBy('created_at', 'desc').limit(1).executeTakeFirst()
  if (row) return signing = { kid: row.kid, key: createPrivateKey(unseal(row.private_sealed)) }
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const kid = random(8)
  await db.insertInto('signing_key').values({ kid, private_sealed: seal(privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()) }).execute()
  return signing = { kid, key: privateKey }
}

export async function jwks() {
  const { kid, key } = await signingKey()
  return { keys: [{ ...createPublicKey(key).export({ format: 'jwk' }), kid, use: 'sig', alg: 'RS256' }] }
}

export async function idToken({ claims }: { claims: Record<string, unknown> }): Promise<string> {
  const { kid, key } = await signingKey()
  const now = Math.floor(deps.now().getTime() / 1000)
  const head = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid }))
  const body = b64(JSON.stringify({ iss: config.url, iat: now, exp: now + TOKEN_S, ...claims }))
  return `${head}.${body}.${b64(sign('sha256', Buffer.from(`${head}.${body}`), key))}`
}

async function redeem(form: Record<string, string | undefined>) {
  const code = await db.deleteFrom('oauth_code').where('code_hash', '=', sha256(form.code ?? '')).returningAll().executeTakeFirst()
  if (!code || code.expires_at < deps.now() || code.redirect_uri !== form.redirect_uri) return { error: 'invalid_grant' }
  const org = await orgs.byAddress(form.client_id ?? '')
  if (!org || org.id !== code.org_id) return { error: 'invalid_client' }
  const byToken = form.client_secret && org.admin_token_hash ? same(sha256(form.client_secret), org.admin_token_hash) : false
  const byVerifier = code.challenge && form.code_verifier ? same(sha256Base64(form.code_verifier), code.challenge) : false
  if (!byToken && !byVerifier) return { error: 'invalid_client' }
  const person = await db.selectFrom('person').selectAll().where('id', '=', code.person_id).executeTakeFirstOrThrow()
  const token = await idToken({ claims: { sub: person.id, aud: form.client_id, email: person.email, email_verified: true, name: person.name ?? person.email, ...code.nonce && { nonce: code.nonce } } })
  return { id_token: token, access_token: token, token_type: 'Bearer', expires_in: TOKEN_S }
}

const sha256Base64 = (text: string) => Buffer.from(sha256(text), 'hex').toString('base64url')

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.get('/.well-known/openid-configuration', async () => ({
    issuer: config.url, authorization_endpoint: `${config.url}/oauth/authorize`, token_endpoint: `${config.url}/oauth/token`, jwks_uri: `${config.url}/oauth/jwks`,
    response_types_supported: ['code'], subject_types_supported: ['public'], id_token_signing_alg_values_supported: ['RS256'],
    scopes_supported: ['openid', 'email', 'profile'], token_endpoint_auth_methods_supported: ['client_secret_post', 'none'], code_challenge_methods_supported: ['S256'],
  }))
  app.get('/oauth/jwks', async () => jwks())

  app.get('/oauth/authorize', async (req: FastifyRequest<{ Querystring: Record<string, string | undefined> }>, reply) => {
    const q = req.query
    const org = await orgs.byAddress(q.client_id ?? '')
    const redirect = q.redirect_uri ?? ''
    if (!org || !q.client_id || !redirect.startsWith(`${q.client_id}/`) || q.response_type !== 'code') return reply.code(400).type('text/plain').send('This sign-in link isn’t complete. Start again from your organization’s address.')
    const person = await personOf(req.headers.cookie)
    if (!person) return reply.redirect(`/sign-in?to=${encodeURIComponent(`${config.url}${req.url}`)}`)
    const code = random()
    await db.insertInto('oauth_code').values({ code_hash: sha256(code), person_id: person.id, org_id: org.id, redirect_uri: redirect, nonce: q.nonce ?? null,
      challenge: q.code_challenge_method === 'S256' ? q.code_challenge ?? null : null, expires_at: new Date(deps.now().getTime() + CODE_MS) }).execute()
    const back = new URL(redirect)
    back.searchParams.set('code', code)
    if (q.state) back.searchParams.set('state', q.state)
    return reply.redirect(back.toString())
  })

  app.post('/oauth/token', async (req: FastifyRequest<{ Body: Record<string, string | undefined> }>, reply) => {
    const answer = await redeem(req.body ?? {})
    return 'error' in answer ? reply.code(400).send(answer) : reply.header('cache-control', 'no-store').send(answer)
  })

  app.get('/auth/google', async (req: FastifyRequest<{ Querystring: { to?: string } }>, reply) => {
    if (!config.googleClientId) return reply.code(503).type('text/plain').send('Google sign-in isn’t set up on this server yet.')
    const state = random(16)
    setCookie({ reply, name: STATE, value: `${state}|${safeReturn(req.query.to)}`, maxAge: 600 })
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
    url.search = new URLSearchParams({ client_id: config.googleClientId, redirect_uri: `${config.url}/auth/google/callback`, response_type: 'code', scope: 'openid email profile', state, prompt: 'select_account' }).toString()
    return reply.redirect(url.toString())
  })

  app.get('/auth/google/callback', async (req: FastifyRequest<{ Querystring: { code?: string; state?: string } }>, reply) => {
    const [state, to] = (cookiesOf(req.headers.cookie).get(STATE) ?? '').split('|')
    if (!state || state !== req.query.state || !req.query.code) return reply.redirect('/sign-in?error=1')
    const answer = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(10_000),
      body: new URLSearchParams({ code: req.query.code, client_id: config.googleClientId!, client_secret: config.googleClientSecret!, redirect_uri: `${config.url}/auth/google/callback`, grant_type: 'authorization_code' }),
    }).then((r) => r.ok ? r.json() : {}).catch(() => ({})) as { id_token?: string }
    const claims = JSON.parse(Buffer.from(answer.id_token?.split('.')[1] ?? '', 'base64url').toString() || '{}') as { sub?: string; email?: string; email_verified?: boolean; name?: string; aud?: string; iss?: string }
    if (!claims.email || !claims.sub || claims.email_verified !== true || claims.aud !== config.googleClientId) return reply.redirect('/sign-in?error=1')
    setCookie({ reply, name: COOKIE, value: await signIn({ email: claims.email, name: claims.name ?? null, sub: `google:${claims.sub}` }), maxAge: SESSION_MS / 1000 })
    return reply.redirect(safeReturn(to))
  })

  app.post('/auth/dev', async (req: FastifyRequest<{ Body: { email?: string; to?: string } }>, reply) => {
    if (!config.devSignIn || !req.body?.email) return reply.code(404).send()
    setCookie({ reply, name: COOKIE, value: await signIn({ email: req.body.email, name: null, sub: null }), maxAge: SESSION_MS / 1000 })
    return reply.redirect(safeReturn(req.body.to))
  })

  app.post('/sign-out', async (req, reply) => {
    const token = cookiesOf(req.headers.cookie).get(COOKIE)
    if (token) await db.deleteFrom('session').where('token_hash', '=', sha256(token)).execute()
    setCookie({ reply, name: COOKIE, value: '', maxAge: 0 })
    return reply.redirect('/')
  })
}
