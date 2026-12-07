import { createHash, timingSafeEqual } from 'node:crypto'
import { once } from 'node:events'
import { chmodSync, rmSync } from 'node:fs'
import type { Server } from 'node:http'
import { createServer, type Server as NetServer } from 'node:net'
import type { Duplex } from 'node:stream'
import type { FastifyReply, FastifyRequest } from 'fastify'
import type { TeamRole } from '@openhut/common/team/team.ts'
import { config } from '../platform/config.ts'
import { basePath, cookieName, publicAddress } from '../platform/address.ts'
import { db } from '../platform/db.ts'
import { HttpError } from '../platform/http-error.ts'
import { newId, newToken, sha } from '../platform/secrets.ts'

const LOCAL = Symbol('local')
const COOKIE = 'openhut_session'
const DEV_OWNER = 'owner@example.com'
export const SESSION_DAYS = 30

export async function who(req: FastifyRequest): Promise<Caller> {
  const caller = await sessionCaller(req) ?? await devCaller(req)
  if (!caller) throw new HttpError(401, 'Sign in first.')
  return caller
}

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

export const googleState = (): string => cookieName('openhut_google_state')

export const cookieOf = ({ req, name }: { req: FastifyRequest; name: string }): string | undefined =>
  (req.headers.cookie ?? '').split(/;\s*/).find((part) => part.startsWith(`${name}=`))?.slice(name.length + 1)

export const sessionToken = (req: FastifyRequest): string | undefined => cookieOf({ req, name: config.cloud ? COOKIE : cookieName(COOKIE) })

export function googleStateCookie({ value, maxAge }: { value: string; maxAge: number }): string {
  return `${googleState()}=${value}; HttpOnly; SameSite=Lax; Path=${basePath()}/api/google-sign-in; Max-Age=${maxAge}${secure()}`
}

export function setSessionCookie({ reply, token }: { reply: FastifyReply; token: string }): void {
  reply.header('set-cookie', cookie(token, SESSION_DAYS * 86400))
}

export function clearSessionCookie(reply: FastifyReply): void {
  reply.header('set-cookie', cookie('', 0))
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

function cookie(value: string, maxAge: number): string {
  return `${config.cloud ? COOKIE : cookieName(COOKIE)}=${value}; HttpOnly; SameSite=Strict; Path=${config.cloud ? '' : basePath()}/; Max-Age=${maxAge}${secure()}`
}

export async function openSession({ accountId, device }: { accountId: string; device?: string }): Promise<string> {
  const token = newToken('ohs')
  await db.insertInto('session').values({ id: newId('ses'), token_hash: sha(token), account_id: accountId, device: device ?? null, expires_at: new Date(Date.now() + SESSION_DAYS * 86_400_000) }).execute()
  await db.deleteFrom('session').where('expires_at', '<', new Date()).execute()
  return token
}

export async function sessionAccount(req: FastifyRequest): Promise<string | undefined> {
  const token = sessionToken(req)
  if (!token) return undefined
  return (await db.selectFrom('session').select('account_id').where('token_hash', '=', sha(token)).where('expires_at', '>', new Date()).executeTakeFirst())?.account_id
}

const secure = (): string => (config.cloud ?? publicAddress()).startsWith('https:') ? '; Secure' : ''

async function sessionCaller(req: FastifyRequest): Promise<Caller | undefined> {
  const accountId = await sessionAccount(req)
  return accountId ? memberOf(accountId) : undefined
}

export const memberOf = (accountId: string): Promise<Caller | undefined> => db.selectFrom('member as m').innerJoin('account as a', 'a.id', 'm.account_id')
  .select(['m.id', 'a.email', 'm.role']).where('m.account_id', '=', accountId).where('m.removed_at', 'is', null).executeTakeFirst()

async function devCaller(req: FastifyRequest): Promise<Caller | undefined> {
  const key = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1]
  if (!key || !config.devKeySha256) return undefined
  if (!timingSafeEqual(createHash('sha256').update(key).digest(), Buffer.from(config.devKeySha256, 'hex'))) return undefined
  const owner = await db.selectFrom('member').select('account_id').where('role', '=', 'owner').executeTakeFirst()
  if (owner) return memberOf(owner.account_id)
  const account = await db.insertInto('account').values({ id: newId('acc'), email: DEV_OWNER }).onConflict((oc) => oc.column('email').doUpdateSet({ email: DEV_OWNER })).returning('id').executeTakeFirstOrThrow()
  await db.insertInto('member').values({ id: newId('usr'), account_id: account.id, role: 'owner' }).execute()
  return memberOf(account.id)
}

export type Caller = { id: string; email: string; role: TeamRole }

export const accountOf = async (memberId: string): Promise<string> => (await db.selectFrom('member').select('account_id').where('id', '=', memberId).executeTakeFirstOrThrow()).account_id

export function peopleOf(json: string): string[] {
  try {
    const people: unknown = JSON.parse(json)
    return Array.isArray(people) ? people.filter((each): each is string => typeof each === 'string') : []
  } catch {
    return []
  }
}
