import { createHash, randomBytes } from 'node:crypto'
import { publicAddress } from '../../server/platform/address.ts'
import { config } from '../../server/platform/config.ts'
import { db } from '../../server/platform/db.ts'
import { HttpError } from '../../server/platform/http-error.ts'
import { newToken, seal, unseal } from '../../server/platform/secrets.ts'
import { broker } from './broker.ts'

// A hosting grant is deliberately separate from discovery and bot tool permissions.
const oauth = 'https://dash.cloudflare.com/oauth2/'
const scopes =
  'zone.read dns.read access-org.read access-idp.read access-app.write access-app.read access-policy.write workers-scripts.admin d1.write d1.read offline_access'
const redirect = () => config.cloud ? broker.redirectUrl() : publicAddress() + '/api/team-apps/callback'
const client = () => {
  // Public PKCE identifier registered for the hosted callback only.
  const id = config.cloudflareClientId ?? (config.cloud === 'https://cloud.openhut.dev' ? '966d571d933d1da50f150a3a9fc47f1b' : undefined)
  if (!id) throw new HttpError(503, 'Cloudflare sign-in is unavailable on this OpenHut installation.')
  return id
}
export type Grant = { token: string; refresh?: string; expires: number }

export async function exchange(fields: Record<string, string>): Promise<Grant> {
  const res = await fetch(oauth + 'token', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
    body: new URLSearchParams({ client_id: client(), ...fields }),
  })
  const data = (await res.json()) as { access_token?: string; refresh_token?: string; expires_in?: number }
  if (!res.ok || !data.access_token) throw new HttpError(409, 'Sign in to Cloudflare again.')
  return {
    token: data.access_token,
    refresh: data.refresh_token ?? fields.refresh_token,
    expires: Date.now() + (data.expires_in ?? 3600) * 1000,
  }
}

export async function startHosting(actor: string, app: string) {
  const state = broker.newState(newToken('host'))
  const verifier = randomBytes(48).toString('base64url')
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: client(),
    redirect_uri: redirect(),
    state,
    scope: scopes,
    code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
  })
  await db.deleteFrom('app_signin').where('expires', '<', new Date()).execute()
  await db
    .insertInto('app_signin')
    .values({ id: state, actor, secret: seal(JSON.stringify({ app, verifier })), expires: new Date(Date.now() + 600000) })
    .execute()
  return { url: oauth + 'auth?' + params }
}

export async function finishHosting(actor: string, state: string, code?: string) {
  const pending = await db
    .deleteFrom('app_signin')
    .where('id', '=', state)
    .where('actor', '=', actor)
    .where('expires', '>', new Date())
    .returning('secret')
    .executeTakeFirst()
  if (!pending) throw new HttpError(409, 'This Cloudflare sign-in expired. Start again.')
  const { app, verifier } = JSON.parse(unseal(pending.secret)) as { app: string; verifier: string }
  if (!code) return { app }
  const grant = await exchange({ grant_type: 'authorization_code', redirect_uri: redirect(), code, code_verifier: verifier })
  const ticket = newToken('zones')
  await db
    .insertInto('app_signin')
    .values({ id: ticket, actor, secret: seal(JSON.stringify(grant)), expires: new Date(Date.now() + 600000) })
    .execute()
  return { app, ticket }
}

export async function pendingGrant(actor: string, id: string): Promise<Grant> {
  const row = await db
    .selectFrom('app_signin')
    .select('secret')
    .where('actor', '=', actor)
    .where('id', '=', id)
    .where('expires', '>', new Date())
    .executeTakeFirst()
  if (!id.startsWith('zones_') || !row) throw new HttpError(409, 'Sign in to Cloudflare again.')
  return JSON.parse(unseal(row.secret))
}
