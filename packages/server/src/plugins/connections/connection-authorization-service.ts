import { sql } from 'kysely'
import { db } from '../../server/platform/db.ts'
import { broker } from './broker.ts'
import { seal, unseal } from '../../server/platform/secrets.ts'
import { CONNECTION_TITLES as TITLES, GOOGLE_KINDS, SIGN_IN_KINDS, type ConnectionAuthorization, type CreateConnectionAuthorization } from '@openhut/common/connections/connection.ts'
import { HttpError, messageOf } from '../../server/platform/http-error.ts'
import { emit } from '../../server/platform/events.ts'
import { asks } from '../../core/asks.ts'
import { github } from '../github/broker.ts'
import { google, type GoogleKind } from './google.ts'
import { MCP_SERVERS, mcp, type SignIn } from '../../server/integrations/mcp/mcp.ts'
import type { Caller } from '../../server/team/identity.ts'
import { connectionService } from './connection-service.ts'
import type { Secret } from './connection-records.ts'

const SIGN_IN_MS = 15 * 60_000

type Stored = { actor: Caller; kind: string; name: string; existingId: string | null; sealed: string; status: 'pending' | 'working' | 'done' | 'failed'; connectionId: string | null; error: string | null }
const signIns = () => db.selectFrom('code').where('kind', '=', 'oauth')
const status = sql<string>`(data::jsonb ->> 'status')`
export const INSTALL_REQUESTED = 'GitHub sent your install request to the account\'s owner. OpenHut connects it as soon as they approve.'

export const connectionAuthorizationService = {
  async create({ actor, kind: chosen, name, url: given, connectionId, askId, permissions }: { actor: Caller } & CreateConnectionAuthorization): Promise<ConnectionAuthorization> {
    const existing = connectionId ? await connectionService.owned({ actor, id: connectionId }) : undefined
    const asked = existing ? signInKind(existing.kind) : chosen
    if (!asked) throw new HttpError(400, 'Pass the kind to sign in to, or the connectionId to reconnect.', { param: 'kind' })
    const pasted = asked === 'mcp' ? serverUrl({ existing, given }) : undefined
    const kind = (pasted && google.kindOf(pasted)) || asked
    const url = kind === 'mcp' ? pasted : knownServer(kind)
    if (kind === 'mcp' && !url) throw new HttpError(400, 'Paste the MCP server URL.', { param: 'url' })
    const state = broker.newState()
    if (askId && (await asks.get({ actor, id: askId })).kind !== 'add_connection') throw new HttpError(400, 'That ask isn\'t for adding a connection.', { param: 'askId' })
    const base = { kind, name: existing?.name ?? name ?? TITLES[kind], actor, connectionId: existing?.id, expires: Date.now() + SIGN_IN_MS, askId, permissions }
    if (kind === 'github') {
      const app = github.app()
      if (!app) throw new HttpError(409, github.NOT_SET_UP)
      await remember(state, { ...base, name: existing?.name ?? app.name })
      return started({ state, kind, authorizationUrl: github.installUrl({ app, state }) })
    }
    if (isGoogle(kind)) {
      const { authorizationUrl, verifier } = await google.beginSignIn({ kind, redirectUri: connectionService.redirectUrl(), state })
      await remember(state, { ...base, verifier })
      return started({ state, kind, authorizationUrl })
    }
    const { authorizationUrl, flow } = await mcp.beginSignIn({ url: url ?? '', redirectUrl: connectionService.redirectUrl(), state })
    await remember(state, { ...base, url, flow })
    return started({ state, kind, authorizationUrl })
  },

  async get({ actor, id }: { actor: Caller; id: string }): Promise<ConnectionAuthorization> {
    const found = await signIns().select(['data', 'expires_at']).where('id', '=', id).where('member_id', '=', actor.id).executeTakeFirst()
    if (!found) throw new HttpError(404, 'That sign-in isn’t waiting anymore. Start it again.')
    const row = { ...JSON.parse(found.data) as Stored, expires_at: found.expires_at }
    const now = started({ state: id, kind: signInKind(row.kind), authorizationUrl: '' })
    if (row.status === 'done') return { ...now, status: 'done', connectionId: row.connectionId ?? undefined }
    if (row.status === 'failed') return { ...now, status: 'failed', connectionId: row.connectionId ?? undefined, error: row.error ?? undefined }
    if (row.expires_at < new Date()) return { ...now, status: 'failed', error: 'This sign-in expired. Start it again.' }
    return now
  },

  async finish(query: { state?: string; code?: string; error?: string; installation_id?: string; setup_action?: string }): Promise<{ kind?: SignInKind; connectionId?: string; error?: string }> {
    const row = query.state ? await db.updateTable('code').set({ data: sql<string>`jsonb_set(data::jsonb, '{status}', '"working"')::text` })
      .where('kind', '=', 'oauth').where('id', '=', query.state).where(status, '=', 'pending').where('expires_at', '>', new Date()).returning(['id', 'data', 'expires_at']).executeTakeFirst() : undefined
    const stored = row && JSON.parse(row.data) as Stored
    const sign = row && stored && pendingOf({ stored, expires: row.expires_at })
    const result = await finishing({ ...query, sign })
    const refused = sign?.askId && result.connectionId && !result.error ? await asks.approve({ actor: sign.actor, id: sign.askId, answer: { connectionId: result.connectionId, permissions: sign.permissions } }).then(() => undefined, messageOf) : undefined
    const error = result.error ?? refused
    if (row && stored) await db.updateTable('code').set({ data: JSON.stringify({ ...stored, status: error ? 'failed' : 'done', connectionId: result.connectionId ?? null, error: error ?? null, sealed: '' } satisfies Stored) }).where('kind', '=', 'oauth').where('id', '=', row.id).execute()
    return { ...result, error }
  },

  async sweep(): Promise<void> {
    await db.deleteFrom('code').where('kind', '=', 'oauth').where('expires_at', '<', new Date(Date.now() - SIGN_IN_MS)).execute()
  },
}

async function finishing({ state, code, error, installation_id: installationId, setup_action: action, sign }: { state?: string; code?: string; error?: string; installation_id?: string; setup_action?: string; sign?: Pending }): Promise<{ kind?: SignInKind; connectionId?: string; error?: string }> {
  if (!sign) return { error: 'This sign-in expired or was already used. Start it again.' }
  if (sign.kind === 'github' && action === 'request') {
    if (sign.askId) emit({ name: 'github.install_requested', actor: sign.actor, target: { type: 'ask', id: sign.askId }, properties: { permissions: sign.permissions ?? {} } })
    return { kind: sign.kind, error: sign.askId ? INSTALL_REQUESTED : 'GitHub sent your install request to the account\'s owner. Connect again once they approve it.' }
  }
  const grant = sign.kind === 'github' ? installationId : code
  if (error || !grant) return { kind: sign.kind, error: `${TITLES[sign.kind]} didn't approve OpenHut (${error ?? 'no code'}).` }
  let connectionId = sign.connectionId
  try {
    if (sign.kind === 'github') await github.claim({ installationId: Number(grant), code })
    const { config, account } = await signedIn({ sign, code: grant })
    connectionId = (await connectionService.save({ actor: sign.actor, kind: sign.kind, name: sign.name, config, account, signIn: sign.kind !== 'github', id: sign.connectionId })).id
    await connectionService.listTools({ actor: sign.actor, connectionId })
    return { kind: sign.kind, connectionId }
  } catch (err) {
    return { kind: sign.kind, connectionId, error: messageOf(err) }
  }
}

function started({ state, kind, authorizationUrl }: { state: string; kind: SignInKind; authorizationUrl: string }): ConnectionAuthorization {
  return { object: 'connection_authorization', id: state, kind, authorizationUrl, status: 'pending' }
}

async function signedIn({ sign, code }: { sign: Pending; code: string }): Promise<{ config: Secret; account: string }> {
  if (sign.kind === 'github') return github.installed(Number(code))
  const redirectUri = connectionService.redirectUrl()
  if (isGoogle(sign.kind)) {
    const config = await google.finishSignIn({ code, verifier: sign.verifier ?? '', redirectUri })
    return { config, account: config.email }
  }
  const url = sign.url ?? ''
  const oauth = await mcp.finishSignIn({ url, redirectUrl: redirectUri, flow: sign.flow ?? {}, code })
  return { config: sign.kind === 'mcp' ? { url, oauth } : { oauth }, account: `${new URL(url).host} · signed in by ${sign.actor.email}` }
}

async function remember(state: string, sign: Pending): Promise<void> {
  const { actor, kind, name, connectionId, expires, ...rest } = sign
  const data = JSON.stringify({ actor, kind, name, existingId: connectionId ?? null, sealed: seal(JSON.stringify(rest)), status: 'pending', connectionId: null, error: null } satisfies Stored)
  const row = { member_id: actor.id, data, expires_at: new Date(expires) }
  await db.insertInto('code').values({ id: state, kind: 'oauth', ...row }).onConflict((conflict) => conflict.column('id').doUpdateSet(row)).execute()
  await connectionAuthorizationService.sweep()
}

function pendingOf({ stored, expires }: { stored: Stored; expires: Date | string }): Pending {
  const rest = stored.sealed ? JSON.parse(unseal(stored.sealed)) as Omit<Pending, 'actor' | 'kind' | 'name' | 'connectionId' | 'expires'> : {}
  return { ...rest, actor: stored.actor, kind: signInKind(stored.kind), name: stored.name, connectionId: stored.existingId ?? undefined, expires: new Date(expires).getTime() }
}

function serverUrl({ existing, given }: { existing?: { config: string }; given?: string }): string | undefined {
  if (!existing) return given
  const url: unknown = connectionService.unsealed(existing.config).url
  return typeof url === 'string' ? url : undefined
}

function knownServer(kind: SignInKind): string | undefined {
  if (kind === 'posthog' || kind === 'linear' || kind === 'composio') return MCP_SERVERS[kind]
  return undefined
}

function signInKind(kind: string): SignInKind {
  if (isSignInKind(kind)) return kind
  throw new HttpError(400, 'This connection uses a key, not a sign-in. Delete it and add it again with a new key.')
}

const isSignInKind = (kind: string): kind is SignInKind => SIGN_IN_KINDS.some((each) => each === kind)
const isGoogle = (kind: SignInKind): kind is GoogleKind => (GOOGLE_KINDS as readonly string[]).includes(kind)

type SignInKind = (typeof SIGN_IN_KINDS)[number]
type Pending = { kind: SignInKind; name: string; actor: Caller; connectionId?: string; expires: number; askId?: string; permissions?: CreateConnectionAuthorization['permissions']; url?: string; flow?: SignIn; verifier?: string }
