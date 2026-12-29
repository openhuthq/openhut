import type { FastifyRequest } from 'fastify'
import { sql, type Selectable } from 'kysely'
import type { Deleted } from '@openhut/common/api.ts'
import { McpScope, type AnswerMcpRequest, type McpAnswer, type McpApp, type McpRequest } from '@openhut/common/team/mcp.ts'
import { stableAddress } from '../platform/address.ts'
import { db } from '../platform/db.ts'
import type { Database } from '../platform/db-schema.ts'
import { emit } from '../platform/events.ts'
import { HttpError } from '../platform/http-error.ts'
import { clientOf } from '../platform/rate-limit.ts'
import { deleted } from '../platform/responses.ts'
import { newId } from '../platform/secrets.ts'
import { auth } from '../team/auth.ts'
import { accountOf, headersOf, type Caller } from '../team/identity.ts'
import type { McpAccess } from './access.ts'

const USED_EVERY_MS = 60_000
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]'])
const DEVICES: [RegExp, string][] = [[/iPhone/, 'iPhone'], [/iPad/, 'iPad'], [/Android/, 'Android'], [/Mac/, 'Mac'], [/Windows/, 'Windows'], [/CrOS/, 'Chromebook'], [/Linux|X11/, 'Linux']]
const EXPIRED = 'This request has expired. Go back to the app and connect again.'
const GONE = 'That app was already removed.'

export const mcpAddress = (): string => `${stableAddress()}/mcp`

export const mcpApps = {
  async feedback(actor: Caller): Promise<boolean> {
    const row = await db.selectFrom('member').select('mcp_feedback').where('id', '=', actor.id).executeTakeFirstOrThrow()
    return row.mcp_feedback
  },

  async setFeedback(actor: Caller, feedback: boolean) {
    await db.updateTable('member').set({ mcp_feedback: feedback }).where('id', '=', actor.id).executeTakeFirstOrThrow()
    return { feedback }
  },

  async list({ actor }: { actor: Caller }): Promise<McpApp[]> {
    const rows = await db.selectFrom('mcp_app').selectAll().where('member_id', '=', actor.id).orderBy(sql`coalesce(last_used_at, created_at)`, 'desc').execute()
    return rows.map(appOf)
  },

  async update({ actor, id, scopes }: { actor: Caller; id: string; scopes: McpScope[] }): Promise<McpApp> {
    const row = await db.updateTable('mcp_app').set({ scopes: allowed(scopes) }).where('id', '=', id).where('member_id', '=', actor.id).returningAll().executeTakeFirst()
    if (!row) throw new HttpError(404, GONE)
    emit({ name: 'mcp_app.updated', actor, target: { type: 'mcp_app', id } })
    return appOf(row)
  },

  async remove({ actor, id }: { actor: Caller; id: string }): Promise<Deleted<'mcp_app'>> {
    const row = await db.selectFrom('mcp_app').select('client_id').where('id', '=', id).where('member_id', '=', actor.id).executeTakeFirst()
    if (!row) throw new HttpError(404, GONE)
    await mcpApps.cut({ memberId: actor.id, clientId: row.client_id })
    emit({ name: 'mcp_app.deleted', actor, target: { type: 'mcp_app', id } })
    return deleted({ id, object: 'mcp_app' })
  },

  async cut({ memberId, clientId }: { memberId: string; clientId?: string }): Promise<void> {
    const rows = await db.deleteFrom('mcp_app').where('member_id', '=', memberId).$if(!!clientId, (query) => query.where('client_id', '=', clientId!)).returning('client_id').execute()
    if (!rows.length) return
    const clients = rows.map((row) => row.client_id)
    const accountId = await accountOf(memberId)
    await db.deleteFrom('oauth_consent').where('client_id', 'in', clients).where('user_id', '=', accountId).execute()
    await db.deleteFrom('oauth_refresh_token').where('client_id', 'in', clients).where('user_id', '=', accountId)
      .where(sql<boolean>`resources @> ${JSON.stringify([mcpAddress()])}::jsonb`).execute()
  },

  async request({ query }: { query: string }): Promise<McpRequest> {
    const { name, host, scopes } = await requested(query)
    return { object: 'mcp_request', name, host, scopes }
  },

  async answer({ actor, req, body: { query, accept, scopes } }: { actor: Caller; req: FastifyRequest; body: AnswerMcpRequest }): Promise<McpAnswer> {
    const { clientId, name, host, asked, scopes: offered } = await requested(query)
    const picked = allowed(scopes).filter((scope) => offered.includes(scope))
    const granted = asked.filter((scope) => scope === 'offline_access' || picked.some((each) => each === scope))
    const { url } = await auth().api.oauth2Consent({ headers: headersOf(req), body: { accept, oauth_query: query, ...granted.length && { scope: granted.join(' ') } } })
      .catch(() => { throw new HttpError(409, EXPIRED) })
    if (accept) {
      if (!new URL(url).searchParams.has('code')) throw new HttpError(409, EXPIRED)
      const kept = { name, host, scopes: picked, device: host ? null : deviceOf(req.headers['user-agent']), ...placeOf(req) }
      const { id } = await db.insertInto('mcp_app').values({ id: newId('mcp'), member_id: actor.id, client_id: clientId, ...kept })
        .onConflict((oc) => oc.columns(['member_id', 'client_id']).doUpdateSet(kept)).returning('id').executeTakeFirstOrThrow()
      emit({ name: 'mcp_app.created', actor, target: { type: 'mcp_app', id } })
    }
    return { object: 'mcp_answer', url }
  },

  async open({ req, accountId, clientId, issuedAt }: { req: FastifyRequest; accountId: string; clientId: string; issuedAt: number }): Promise<McpAccess | undefined> {
    const row = await allowedApps().where('p.client_id', '=', clientId).where('p.created_at', '<', new Date((issuedAt + 1) * 1000)).where('m.account_id', '=', accountId).executeTakeFirst()
    if (!row) return undefined
    const now = new Date()
    await db.updateTable('mcp_app').set({ last_used_at: now, ...placeOf(req) }).where('id', '=', row.id)
      .where((eb) => eb.or([eb('last_used_at', 'is', null), eb('last_used_at', '<', new Date(now.getTime() - USED_EVERY_MS))])).execute()
    return { caller: { id: row.member_id, email: row.email, role: row.role }, app: row.name, client: row.id, scopes: new Set(row.scopes.filter((scope) => scope !== 'feedback' || row.mcp_feedback)) }
  },

  async mayChat(id: string): Promise<Caller> {
    const row = await allowedApps().where('p.id', '=', id).executeTakeFirst()
    if (!row?.scopes.includes('chat')) throw new HttpError(403, 'This app can’t chat with bots any more. Its person can change that in Settings › MCP.')
    return { id: row.member_id, email: row.email, role: row.role }
  },

  async offer(): Promise<void> {
    await db.insertInto('oauth_resource').values({ id: newId('aut'), identifier: mcpAddress(), name: 'OpenHut', created_at: new Date(), updated_at: new Date() })
      .onConflict((oc) => oc.column('identifier').doNothing()).execute()
  },
}

const allowedApps = () => db.selectFrom('mcp_app as p').innerJoin('member as m', 'm.id', 'p.member_id').innerJoin('account as a', 'a.id', 'm.account_id')
  .select(['p.id', 'p.name', 'p.scopes', 'm.mcp_feedback', 'm.id as member_id', 'm.role', 'a.email']).where('m.removed_at', 'is', null)

async function requested(query: string): Promise<{ clientId: string; name: string; host: string | null; asked: string[]; scopes: McpScope[] }> {
  const params = new URLSearchParams(query)
  const clientId = params.get('client_id') ?? ''
  const client = await auth().api.getOAuthClientPublicPrelogin({ body: { client_id: clientId, oauth_query: query } }).catch(() => { throw new HttpError(409, EXPIRED) })
  const addresses = params.getAll('resource')
  if (addresses.length !== 1 || addresses[0] !== mcpAddress()) throw new HttpError(400, `This app asked for a different OpenHut address. Add it again with ${mcpAddress()}.`)
  const asked = (params.get('scope') ?? '').split(' ').filter(Boolean)
  const scopes = McpScope.options.filter((scope) => asked.includes(scope))
  return { clientId, name: nameOf(client.client_name), host: hostOf(params.get('redirect_uri') ?? ''), asked, scopes: scopes.length ? allowed(scopes) : [...McpScope.options] }
}

function hostOf(address: string): string | null {
  if (!URL.canParse(address)) throw new HttpError(400, EXPIRED)
  const { protocol, hostname, host } = new URL(address)
  return protocol === 'https:' && !LOOPBACK.has(hostname) ? host : null
}

const nameOf = (name = ''): string => name.replace(/\s+/g, ' ').replace(/\p{C}/gu, '').replace(/\((?:openhut|mcp-remote)\) *$/i, '').trim().slice(0, 60) || 'An app'

const allowed = (scopes: McpScope[]): McpScope[] => McpScope.options.filter((scope) => scope === 'read' || scopes.includes(scope))

const deviceOf = (userAgent = ''): string | null => DEVICES.find(([pattern]) => pattern.test(userAgent))?.[1] ?? null

function placeOf(req: FastifyRequest): { ip: string; country: string | null } {
  const country = String(req.headers['cf-ipcountry'])
  return { ip: clientOf(req), country: /^(?!XX)[A-Z]{2}$/.test(country) ? country : null }
}

function appOf(row: Selectable<Database['mcp_app']>): McpApp {
  return {
    id: row.id, object: 'mcp_app', name: nameOf(row.name), host: row.host, device: row.device, country: row.country, ip: row.ip, scopes: row.scopes,
    createdAt: new Date(row.created_at).toISOString(), lastUsedAt: row.last_used_at ? new Date(row.last_used_at).toISOString() : null,
  }
}
