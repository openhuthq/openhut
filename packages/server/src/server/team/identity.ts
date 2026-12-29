import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { once } from 'node:events'
import { chmodSync, rmSync } from 'node:fs'
import type { Server } from 'node:http'
import { createServer, type Server as NetServer } from 'node:net'
import type { Duplex } from 'node:stream'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { PASS_HEADER } from '@openhut/common/team/pass.ts'
import type { TeamRole } from '@openhut/common/team/team.ts'
import { config } from '../platform/config.ts'
import { cookieName } from '../platform/address.ts'
import { db } from '../platform/db.ts'
import { HttpError } from '../platform/http-error.ts'
import { orgScope } from '../platform/org-scope.ts'
import { newId, sha } from '../platform/secrets.ts'
import { auth } from './auth.ts'

const LOCAL = Symbol('local')
const LEGACY = 'openhut_session'
const DEV_OWNER = 'owner@example.com'
export const SESSION_DAYS = 30

const ACTING = 'x-openhut-acting'
const acting = new Map<string, Caller>()

export async function actingAs<T>(caller: Caller, run: (headers: Record<string, string>) => Promise<T>): Promise<T> {
  const key = randomUUID()
  acting.set(key, caller)
  try {
    return await run({ [ACTING]: key })
  } finally {
    acting.delete(key)
  }
}

const PASS_MS = 15 * 60_000
const passes = new Map<string, { accountId: string; to: string; until: number }>()
const passTo = (path: string): string => `${orgScope.maybe()} ${path}`

export async function passFor({ actor, path }: { actor: Caller; path: string }): Promise<string> {
  for (const [old, { until }] of passes) if (until < Date.now()) passes.delete(old)
  const pass = randomUUID()
  passes.set(pass, { accountId: await accountOf(actor.id), to: passTo(path), until: Date.now() + PASS_MS })
  return pass
}

async function passCaller(req: FastifyRequest): Promise<Caller | undefined> {
  const pass = passes.get(String(req.headers[PASS_HEADER]))
  return pass && pass.until > Date.now() && req.method === 'POST' && pass.to === passTo(req.url) ? memberOf(pass.accountId) : undefined
}

export async function who(req: FastifyRequest): Promise<Caller> {
  const caller = acting.get(String(req.headers[ACTING])) ?? await passCaller(req) ?? await sessionCaller(req) ?? await devCaller(req)
  if (!caller) throw new HttpError(401, 'Sign in first.')
  return caller
}

export const isActing = (req: FastifyRequest): boolean => acting.has(String(req.headers[ACTING]))

export async function requireSignIn(req: FastifyRequest): Promise<void> {
  await who(req)
}

export const isAdmin = (caller: Caller): boolean => caller.role === 'owner' || caller.role === 'admin'

export function requireAdmin(caller: Caller): void {
  if (!isAdmin(caller)) throw new HttpError(403, 'Only the owner or an admin can do that.')
}

export async function admin(req: FastifyRequest): Promise<Caller> {
  const caller = await who(req)
  requireAdmin(caller)
  return caller
}

export function isLocal(req: FastifyRequest): boolean {
  return !!(req.raw.socket as (Duplex & { [LOCAL]?: true }) | undefined)?.[LOCAL]
}

export async function requireLocal(req: FastifyRequest): Promise<void> {
  if (!isLocal(req)) throw new HttpError(403, 'Run this on the server: docker exec openhut openhut <command>.')
}

export const cookieOf = ({ req, name }: { req: FastifyRequest; name: string }): string | undefined =>
  (req.headers.cookie ?? '').split(/;\s*/).find((part) => part.startsWith(`${name}=`))?.slice(name.length + 1)

export function headersOf(req: FastifyRequest): Headers {
  const headers = new Headers()
  for (const [name, value] of Object.entries(req.headers)) for (const each of [value ?? []].flat()) headers.append(name, String(each))
  return headers
}

export async function setSessionCookie({ reply, token }: { reply: FastifyReply; token: string }): Promise<void> {
  const ctx = await auth().$context
  const { name, attributes } = ctx.authCookies.sessionToken
  const signed = encodeURIComponent(`${token}.${createHmac('sha256', ctx.secret).update(token).digest('base64')}`)
  reply.header('set-cookie', `${name}=${signed}; Path=${attributes.path ?? '/'}; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${attributes.secure ? '; Secure' : ''}`)
}

export async function endSession({ req, reply }: { req: FastifyRequest; reply: FastifyReply }): Promise<void> {
  const ctx = await auth().$context
  const found = await auth().api.getSession({ headers: headersOf(req) }).catch(() => null)
  if (found) await ctx.internalAdapter.deleteSession(found.session.token)
  const legacy = legacyToken(req)
  if (legacy) await db.deleteFrom('session').where('token_hash', '=', sha(legacy)).execute()
  const { name, attributes } = ctx.authCookies.sessionToken
  reply.header('set-cookie', `${name}=; Path=${attributes.path ?? '/'}; HttpOnly; SameSite=Lax; Max-Age=0${attributes.secure ? '; Secure' : ''}`)
}

export async function listenLocally({ server, path }: { server: Server; path: string }): Promise<NetServer> {
  const pipe = process.platform === 'win32'
  if (!pipe) rmSync(path, { force: true })
  const local = createServer((conn) => { server.emit('connection', Object.assign(conn, { [LOCAL]: true })) })
  const umask = process.umask(0o177)
  try {
    await once(local.listen(path), 'listening')
  } finally {
    process.umask(umask)
  }
  if (!pipe) chmodSync(path, 0o600)
  return local
}

export async function openSession({ accountId, device }: { accountId: string; device?: string }): Promise<string> {
  const ctx = await auth().$context
  return (await ctx.internalAdapter.createSession(accountId, false, device ? { device } : undefined)).token
}

export async function sessionIdOf(req: FastifyRequest): Promise<string | undefined> {
  return (await auth().api.getSession({ headers: headersOf(req) }).catch(() => null))?.session.id
}

export async function sessionAccount(req: FastifyRequest): Promise<string | undefined> {
  const found = await auth().api.getSession({ headers: headersOf(req) }).catch(() => null)
  if (found) return found.user.id
  const legacy = legacyToken(req)
  return legacy ? (await db.selectFrom('session').select('account_id').where('token_hash', '=', sha(legacy)).where('expires_at', '>', new Date()).executeTakeFirst())?.account_id : undefined
}

const legacyToken = (req: FastifyRequest): string | undefined => cookieOf({ req, name: config.cloud ? LEGACY : cookieName(LEGACY) })

async function sessionCaller(req: FastifyRequest): Promise<Caller | undefined> {
  const accountId = await sessionAccount(req)
  return accountId ? memberOf(accountId) : undefined
}

export const memberOf = (accountId: string): Promise<Caller | undefined> => db.selectFrom('member as m').innerJoin('account as a', 'a.id', 'm.account_id')
  .select(['m.id', 'a.email', 'm.role']).where('m.account_id', '=', accountId).where('m.removed_at', 'is', null).executeTakeFirst()

export async function devCaller(req: FastifyRequest): Promise<Caller | undefined> {
  const key = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1]
  if (!key || !config.devKeySha256) return undefined
  if (!timingSafeEqual(createHash('sha256').update(key).digest(), Buffer.from(config.devKeySha256, 'hex'))) return undefined
  const owner = await db.selectFrom('member').select('account_id').where('role', '=', 'owner').executeTakeFirst()
  if (owner) return memberOf(owner.account_id)
  const account = await db.insertInto('account').values({ id: newId('acc'), email: DEV_OWNER, email_verified: true }).onConflict((oc) => oc.column('email').doUpdateSet({ email: DEV_OWNER })).returning('id').executeTakeFirstOrThrow()
  await db.insertInto('member').values({ id: newId('usr'), account_id: account.id, role: 'owner' }).execute()
  return memberOf(account.id)
}

export type Caller = { id: string; email: string; role: TeamRole }

export const accountOf = async (memberId: string): Promise<string> => (await db.selectFrom('member').select('account_id').where('id', '=', memberId).executeTakeFirstOrThrow()).account_id
