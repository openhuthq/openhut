import { randomBytes } from 'node:crypto'
import type { Deleted } from '@openhut/common/api.ts'
import type { CreatePerson, Invite, Me, MemberRole, Person, Session, Setup } from '@openhut/common/team/team.ts'
import { config } from '../platform/config.ts'
import { basePath, checkAddress, publicAddress, saveAddress } from '../platform/address.ts'
import { db, isUniqueViolation } from '../platform/db.ts'
import { emit } from '../platform/events.ts'
import { HttpError } from '../platform/http-error.ts'
import { deleted } from '../platform/responses.ts'
import { checkPassword, hashPassword, newId, newToken, sha } from '../platform/secrets.ts'
import { settings } from '../platform/settings.ts'
import { orgScope } from '../platform/org-scope.ts'
import { google } from '../../plugins/connections/google.ts'
import { smtp } from '../integrations/smtp/smtp.ts'
import { accountOf, openSession, requireAdmin, SESSION_DAYS, type Caller } from './identity.ts'

const DAY_MS = 86_400_000
const INVITE_DAYS = 7
const RESET_MS = 60 * 60_000
const SIGN_IN_MS = 10 * 60_000
const MAX_PENDING = 1000
const HAS_OWNER = 'This install already has an owner. Sign in, or ask them for an invite link.'
const USED_INVITE = 'This invite link was already used or has expired. Ask for a new one.'
const googleSignIns = new Map<string, { verifier: string; expires: number }>()

export const teamService = {
  async setup(): Promise<Setup> {
    return {
      object: 'setup', open: !(await claimedOwner()), googleSignIn: settings.googleSignIn(), passwordReset: !!settings.smtp(),
      cloudUrl: config.cloud ?? null, updatesManaged: !!config.cloud, stableBase: config.cloud ? `/${orgScope.current()}` : '',
    }
  },

  async resetOwner({ password }: { password: string }): Promise<{ object: 'owner_reset'; url: string }> {
    const owner = await db.selectFrom('member').select('account_id').where('role', '=', 'owner').executeTakeFirst()
    if (!owner) throw new HttpError(404, 'This install has no owner yet. Open it and create the owner account.')
    await db.updateTable('account').set({ pass: await hashPassword(password) }).where('id', '=', owner.account_id).execute()
    await db.deleteFrom('session').where('account_id', '=', owner.account_id).execute()
    await db.deleteFrom('code').where('kind', '=', 'password_reset').execute()
    emit({ name: 'owner.reset' })
    return { object: 'owner_reset', url: publicAddress() }
  },

  async createPerson({ input, accountId }: { input: CreatePerson; accountId?: string }): Promise<{ person: Person; token?: string }> {
    const person = 'inviteToken' in input ? await acceptInvite({ ...input, accountId }) : await claimOwner(input)
    emit({ name: 'person.joined', actor: person, target: { type: 'person', id: person.id, role: person.role } })
    return { person, ...!accountId && { token: await openSession({ accountId: await accountOf(person.id) }) } }
  },

  async createSession({ email, password }: { email: string; password: string }): Promise<{ session: Session; token: string }> {
    const account = await db.selectFrom('account').select(['id', 'pass']).where('email', '=', email).executeTakeFirst()
    const member = account && await peopleQuery().where('m.account_id', '=', account.id).executeTakeFirst()
    if (!(await checkPassword({ password, stored: account?.pass })) || !account || (!member && !config.cloud)) throw new HttpError(401, 'That email and password don\'t match. Try again.')
    const token = await openSession({ accountId: account.id })
    return sessionOf({ person: member ? personOf(member) : await accountPerson(account.id), token })
  },

  async endSession({ token }: { token: string | undefined }): Promise<void> {
    if (token) await db.deleteFrom('session').where('token_hash', '=', sha(token)).execute()
  },

  async me({ caller }: { caller: Caller }): Promise<Me> {
    const row = await peopleQuery().where('m.id', '=', caller.id).executeTakeFirstOrThrow()
    return { object: 'me', user: personOf(row), timeZone: settings.timeZone(), website: settings.website() ?? null, teamName: settings.teamName() ?? null }
  },

  async updateMe({ caller, name }: { caller: Caller; name: string }): Promise<Me> {
    await db.updateTable('account').set({ name }).where('id', '=', await accountOf(caller.id)).execute()
    return teamService.me({ caller })
  },

  async listPeople(): Promise<Person[]> {
    return (await peopleQuery().where('m.removed_at', 'is', null).orderBy('m.created_at').execute()).map(personOf)
  },

  async updatePerson({ actor, id, role }: { actor: Caller; id: string; role: MemberRole }): Promise<Person> {
    requireAdmin(actor)
    const row = await db.updateTable('member').set({ role }).where('id', '=', id).where('role', '!=', 'owner').where('removed_at', 'is', null).returning('id').executeTakeFirst()
    if (!row) throw new HttpError(404, 'That person isn\'t on the team, or is the owner, whose role stays.')
    emit({ name: 'person.role_changed', actor, target: { type: 'person', id, role } })
    return personOf(await peopleQuery().where('m.id', '=', id).executeTakeFirstOrThrow())
  },

  async deletePerson({ actor, id }: { actor: Caller; id: string }): Promise<Deleted<'person'>> {
    requireAdmin(actor)
    if (id === actor.id) throw new HttpError(403, 'You can\'t remove yourself.')
    const row = await db.updateTable('member').set({ removed_at: new Date() }).where('id', '=', id).where('role', '!=', 'owner').where('removed_at', 'is', null).returning('id').executeTakeFirst()
    if (!row) throw new HttpError(404, 'That person isn\'t on the team, or is the owner, who always stays.')
    await db.deleteFrom('code').where('member_id', '=', id).execute()
    emit({ name: 'person.removed', actor, target: { type: 'person', id } })
    return deleted({ id, object: 'person' })
  },

  async createInvite({ actor, role }: { actor: Caller; role: MemberRole }): Promise<Invite> {
    requireAdmin(actor)
    const token = newToken('ohi')
    const id = newId('inv')
    const expiresAt = new Date(Date.now() + INVITE_DAYS * DAY_MS)
    await db.insertInto('code').values({ id, kind: 'invite', token_hash: sha(token), member_id: actor.id, data: JSON.stringify({ role }), expires_at: expiresAt }).execute()
    await db.deleteFrom('code').where('expires_at', '<', new Date()).execute()
    emit({ name: 'invite.created', actor, target: { type: 'invite', id, role } })
    return { ...inviteOf({ id, data: JSON.stringify({ role }), expires_at: expiresAt }), link: `${publicAddress()}/invite/${token}` }
  },

  async getInvite({ token }: { token: string }): Promise<Invite> {
    const row = await db.selectFrom('code').select(['id', 'data', 'expires_at']).where('kind', '=', 'invite').where('token_hash', '=', sha(token)).where('expires_at', '>', new Date()).executeTakeFirst()
    if (!row) throw new HttpError(410, USED_INVITE)
    return inviteOf(row)
  },

  async listInvites({ actor }: { actor: Caller }): Promise<Invite[]> {
    requireAdmin(actor)
    return (await db.selectFrom('code').select(['id', 'data', 'expires_at']).where('kind', '=', 'invite').where('expires_at', '>', new Date()).orderBy('expires_at', 'desc').execute()).map(inviteOf)
  },

  async deleteInvite({ actor, id }: { actor: Caller; id: string }): Promise<Deleted<'invite'>> {
    requireAdmin(actor)
    const row = await db.deleteFrom('code').where('kind', '=', 'invite').where('id', '=', id).returning('id').executeTakeFirst()
    if (!row) throw new HttpError(404, 'That invite link was already used, revoked or has expired.')
    emit({ name: 'invite.revoked', actor, target: { type: 'invite', id } })
    return deleted({ id, object: 'invite' })
  },

  async createPasswordReset({ email }: { email: string }): Promise<{ object: 'password_reset' }> {
    const server = settings.smtp()
    if (!server) throw new HttpError(409, 'This install can\'t send email. Ask the owner to reset your password.')
    const member = await peopleQuery().where('a.email', '=', email).where('m.removed_at', 'is', null).executeTakeFirst()
    if (member) {
      const token = newToken('ohr')
      await db.insertInto('code').values({ id: newId('rst'), kind: 'password_reset', token_hash: sha(token), member_id: member.id, expires_at: new Date(Date.now() + RESET_MS) }).execute()
      await smtp.send({ server, to: email, subject: 'Reset your OpenHut password', text: `Open this link to pick a new password. It works once, for an hour.\n\n${publicAddress()}/reset?token=${token}\n\nIf you didn't ask for this, ignore this email.` })
    }
    return { object: 'password_reset' }
  },

  async finishPasswordReset({ token, password }: { token: string; password: string }): Promise<{ session: Session; token: string }> {
    const pass = await hashPassword(password)
    const reset = await db.deleteFrom('code').where('kind', '=', 'password_reset').where('token_hash', '=', sha(token)).where('expires_at', '>', new Date()).returning('member_id').executeTakeFirst()
    const member = reset?.member_id && await peopleQuery().where('m.id', '=', reset.member_id).where('m.removed_at', 'is', null).executeTakeFirst()
    if (!member) throw new HttpError(410, 'This reset link was already used or has expired. Ask for a new one.')
    await db.updateTable('account').set({ pass }).where('id', '=', member.account_id).execute()
    await db.deleteFrom('session').where('account_id', '=', member.account_id).execute()
    return sessionOf({ person: personOf(member), token: await openSession({ accountId: member.account_id }) })
  },

  beginGoogleSignIn(): { url: string; state: string } {
    if (!settings.googleSignIn()) throw new HttpError(409, 'Sign in with Google is off on this install.')
    const state = randomBytes(18).toString('base64url')
    const verifier = randomBytes(32).toString('base64url')
    for (const [key, each] of googleSignIns) if (each.expires < Date.now() || googleSignIns.size > MAX_PENDING) googleSignIns.delete(key)
    googleSignIns.set(state, { verifier, expires: Date.now() + SIGN_IN_MS })
    return { url: google.signInUrl({ redirectUri: googleRedirectUri(), state, verifier }), state }
  },

  async finishGoogleSignIn({ state, code, browserState }: { state: string; code: string; browserState: string | undefined }): Promise<string> {
    const pending = googleSignIns.get(state)
    googleSignIns.delete(state)
    if (!pending || pending.expires < Date.now() || state !== browserState || !settings.googleSignIn()) throw new HttpError(400, 'That Google sign-in expired. Try again.')
    const { email, picture } = await google.verifiedEmail({ code, verifier: pending.verifier, redirectUri: googleRedirectUri() })
    const member = email && await peopleQuery().where('a.email', '=', email).where('m.removed_at', 'is', null).executeTakeFirst()
    if (!member) throw new HttpError(403, `${email ?? 'That Google account'} isn't on this team. Ask for an invite with that email.`)
    await keepPicture({ accountId: member.account_id, picture })
    return openSession({ accountId: member.account_id })
  },
}

export function returnPath(to: string): string {
  const base = basePath()
  const path = base && to.startsWith(`${base}/`) ? to.slice(base.length) : to
  if (path.length > 500 || !/^\/(?![/\\])[^\s\\]*$/.test(path)) throw new HttpError(400, 'Send a path on this install to come back to, like /agents.', { param: 'to' })
  return path
}

export const googleRedirectUri = (): string => `${publicAddress()}/api/google-sign-in/callback`

const peopleQuery = () => db.selectFrom('member as m').innerJoin('account as a', 'a.id', 'm.account_id')
  .select(['m.id', 'm.account_id', 'm.role', 'm.created_at', 'm.removed_at', 'a.email', 'a.name', 'a.picture', 'a.pass'])

type PersonRow = { id: string; account_id: string; role: Person['role']; created_at: Date; email: string; name: string; picture: string | null }

async function accountPerson(accountId: string): Promise<Person> {
  const account = await db.selectFrom('account').selectAll().where('id', '=', accountId).executeTakeFirstOrThrow()
  return personOf({ ...account, id: accountId, account_id: accountId, role: 'member' })
}

async function claimedOwner(): Promise<boolean> {
  return !!(await db.selectFrom('member').select('id').where('role', '=', 'owner').executeTakeFirst())
}

async function claimOwner({ address, email, password }: { address?: string; email: string; password: string }): Promise<Person> {
  if (config.cloud) throw new HttpError(409, HAS_OWNER)
  const origin = address ? checkAddress(address) : undefined
  const pass = await hashPassword(password)
  const id = await db.transaction().execute(async (trx) => {
    if (await trx.selectFrom('member').select('id').where('role', '=', 'owner').executeTakeFirst()) throw new HttpError(409, HAS_OWNER)
    const account = await trx.insertInto('account').values({ id: newId('acc'), email, pass }).returning('id').executeTakeFirstOrThrow()
    return (await trx.insertInto('member').values({ id: newId('usr'), account_id: account.id, role: 'owner' }).returning('id').executeTakeFirstOrThrow()).id
  }).catch(async (err: unknown) => {
    if (!isUniqueViolation(err)) throw err
    throw await claimedOwner() ? new HttpError(409, HAS_OWNER) : new HttpError(409, 'Someone already uses that email. Use another one.', { param: 'email' })
  })
  if (origin) await saveAddress(origin)
  const owner = personOf(await peopleQuery().where('m.id', '=', id).executeTakeFirstOrThrow())
  emit({ name: 'setup.completed', actor: owner, target: { type: 'person', id } })
  return owner
}

async function acceptInvite({ inviteToken, name, email, password, accountId }: { inviteToken: string; name: string; email: string; password: string; accountId?: string }): Promise<Person> {
  const id = await db.transaction().execute(async (trx) => {
    const invite = await trx.deleteFrom('code').where('kind', '=', 'invite').where('token_hash', '=', sha(inviteToken)).where('expires_at', '>', new Date()).returning('data').executeTakeFirst()
    if (!invite) throw new HttpError(410, USED_INVITE)
    const existing = accountId ? undefined : await trx.selectFrom('account').select(['id', 'pass']).where('email', '=', email).executeTakeFirst()
    if (existing && !(await checkPassword({ password, stored: existing.pass }))) throw new HttpError(409, 'That email already has an account. Sign in first, then open the invite link again.', { param: 'email' })
    const account = accountId ?? existing?.id ?? (await trx.insertInto('account').values({ id: newId('acc'), email, name, pass: await hashPassword(password) }).returning('id').executeTakeFirstOrThrow()).id
    return (await trx.insertInto('member').values({ id: newId('usr'), account_id: account, role: roleOf(invite.data) }).returning('id').executeTakeFirstOrThrow()).id
  }).catch((err: unknown) => { throw isUniqueViolation(err) ? new HttpError(409, 'That email already has an account. Sign in first, then open the invite link again.', { param: 'email' }) : err })
  return personOf(await peopleQuery().where('m.id', '=', id).executeTakeFirstOrThrow())
}

function roleOf(data: string): MemberRole {
  return (JSON.parse(data) as { role?: MemberRole }).role === 'admin' ? 'admin' : 'member'
}

function sessionOf({ person, token }: { person: Person; token: string }): { session: Session; token: string } {
  return { session: { id: sha(token).slice(0, 16), object: 'session', person, expiresAt: new Date(Date.now() + SESSION_DAYS * DAY_MS).toISOString() }, token }
}

function inviteOf(row: { id: string; data: string; expires_at: Date | string }): Invite {
  const expires = new Date(row.expires_at)
  return { id: row.id, object: 'invite', role: roleOf(row.data), createdAt: new Date(expires.getTime() - INVITE_DAYS * DAY_MS).toISOString(), expiresAt: expires.toISOString() }
}

export function pictureOf(value: unknown): string | undefined {
  return typeof value === 'string' && value.length <= 2000 && /^https:\/\/[^\s"'<>]+$/.test(value) ? value : undefined
}

async function keepPicture({ accountId, picture }: { accountId: string; picture: unknown }): Promise<void> {
  const url = pictureOf(picture)
  if (url) await db.updateTable('account').set({ picture: url }).where('id', '=', accountId).execute()
}

function personOf(row: PersonRow): Person {
  return { id: row.id, object: 'person', email: row.email, name: row.name || row.email.split('@')[0] || row.email, ...row.picture ? { picture: row.picture } : {}, role: row.role, joinedAt: new Date(row.created_at).toISOString() }
}
