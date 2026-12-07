import { createHash, createPublicKey, verify, type JsonWebKeyInput } from 'node:crypto'
import * as z from 'zod/mini'
import { config } from '../platform/config.ts'
import { HttpError } from '../platform/http-error.ts'

const TIMEOUT_MS = 10_000
const SKEW_S = 60
const Discovery = z.object({ issuer: z.string(), authorization_endpoint: z.string(), token_endpoint: z.string(), jwks_uri: z.string() })
const Keys = z.object({ keys: z.array(z.looseObject({ kid: z.optional(z.string()), kty: z.string() })) })
const Header = z.object({ alg: z.enum(['RS256', 'ES256']), kid: z.optional(z.string()) })
const Claims = z.looseObject({
  iss: z.string(), aud: z.union([z.string(), z.array(z.string())]), exp: z.number(), iat: z.optional(z.number()), nonce: z.optional(z.string()),
  email: z.optional(z.string()), email_verified: z.optional(z.boolean()), picture: z.optional(z.string()),
})
const TokenReply = z.object({ id_token: z.string() })

export const oidc = {
  on: (): boolean => !!config.authIssuer,

  async signInUrl({ audience, redirectUri, state, nonce, verifier }: { audience: string; redirectUri: string; state: string; nonce: string; verifier: string }): Promise<string> {
    const url = new URL((await discovery()).authorization_endpoint)
    const params = { response_type: 'code', client_id: audience, redirect_uri: redirectUri, scope: 'openid email', state, nonce, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' }
    for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value)
    return url.toString()
  },

  async signedIn({ audience, redirectUri, code, nonce, verifier }: { audience: string; redirectUri: string; code: string; nonce: string; verifier: string }): Promise<{ email: string; picture?: string }> {
    const found = await discovery()
    const res = await fetch(found.token_endpoint, {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS),
      body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri, client_id: audience, code_verifier: verifier }),
    })
    const reply = z.safeParse(TokenReply, await res.json().catch(() => undefined))
    if (!res.ok || !reply.success) throw new HttpError(502, 'The sign-in service didn\'t finish the sign-in. Try again.')
    const claims = await verified({ token: reply.data.id_token, jwksUri: found.jwks_uri })
    return { email: checked({ claims, audience, nonce }), picture: claims.picture }
  },
}

export function checked({ claims, audience, nonce, now = Date.now() / 1000 }: { claims: z.output<typeof Claims>; audience: string; nonce: string; now?: number }): string {
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud]
  if (claims.iss.replace(/\/$/, '') !== config.authIssuer) throw new HttpError(401, 'That sign-in came from another service.')
  if (!audiences.includes(audience)) throw new HttpError(401, 'That sign-in was meant for another address.')
  if (claims.exp + SKEW_S < now) throw new HttpError(401, 'That sign-in expired. Try again.')
  if (claims.nonce !== nonce) throw new HttpError(401, 'That sign-in doesn\'t match this browser. Try again.')
  if (!claims.email || claims.email_verified === false) throw new HttpError(401, 'The sign-in service didn\'t confirm your email.')
  return claims.email.toLowerCase()
}

export async function verified({ token, jwksUri }: { token: string; jwksUri: string }): Promise<z.output<typeof Claims>> {
  const [head = '', body = '', signature = ''] = token.split('.')
  const header = z.safeParse(Header, parseJson(head))
  const claims = z.safeParse(Claims, parseJson(body))
  if (!header.success || !claims.success) throw new HttpError(401, 'The sign-in service sent a token OpenHut can\'t read.')
  const keys = z.safeParse(Keys, await fetch(jwksUri, { signal: AbortSignal.timeout(TIMEOUT_MS) }).then((res) => res.json()).catch(() => undefined))
  const jwk = keys.data?.keys.find((each) => !header.data.kid || each.kid === header.data.kid)
  if (!jwk) throw new HttpError(401, 'The sign-in service\'s key isn\'t published.')
  const key = createPublicKey({ key: jwk, format: 'jwk' } as JsonWebKeyInput)
  const data = Buffer.from(`${head}.${body}`)
  const sig = Buffer.from(signature, 'base64url')
  const ok = header.data.alg === 'RS256' ? verify('RSA-SHA256', data, key, sig) : verify('sha256', data, { key, dsaEncoding: 'ieee-p1363' }, sig)
  if (!ok) throw new HttpError(401, 'That sign-in token isn\'t signed by the sign-in service.')
  return claims.data
}

let found: { issuer: string; discovery: Promise<z.output<typeof Discovery>> } | undefined

function discovery(): Promise<z.output<typeof Discovery>> {
  if (!config.authIssuer) throw new HttpError(409, 'Signing in through another service is off on this install.')
  const issuer = config.authIssuer
  if (found?.issuer !== issuer) found = { issuer, discovery: fetch(`${issuer}/.well-known/openid-configuration`, { signal: AbortSignal.timeout(TIMEOUT_MS) }).then((res) => res.json()).then((body) => z.parse(Discovery, body)) }
  const current = found
  current.discovery.catch(() => { if (found === current) found = undefined })
  return current.discovery
}

function parseJson(part: string): unknown {
  try {
    return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'))
  } catch {
    return undefined
  }
}
