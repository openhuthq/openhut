import { randomBytes } from 'node:crypto'
import { sql, type Selectable } from 'kysely'
import type { Deleted } from '@openhut/common/api.ts'
import type { CreatePerson, Invite, Me, MemberRole, Person, Session, Setup } from '@openhut/common/team/team.ts'
import { config } from '../platform/config.ts'
import { basePath, checkAddress, publicAddress, saveAddress } from '../platform/address.ts'
import { db, isUniqueViolation } from '../platform/db.ts'
import type { Database } from '../platform/db-schema.ts'
import { emit } from '../platform/events.ts'
import { HttpError } from '../platform/http-error.ts'
import { deleted } from '../platform/responses.ts'
import { checkPassword, hashPassword, newId, newToken, sha } from '../platform/secrets.ts'
import { settings } from '../platform/settings.ts'
import { google } from '../../plugins/broker/google.ts'
import { oidc } from './oidc.ts'
import { smtp } from '../integrations/smtp/smtp.ts'
import { requireAdmin, SESSION_DAYS, type Caller } from './identity.ts'

const DAY_MS = 86_400_000
const INVITE_DAYS = 7
const RESET_MS = 60 * 60_000
const SIGN_IN_MS = 10 * 60_000
const MAX_PENDING = 1000
const HAS_OWNER = 'This install already has an owner. Sign in, or ask them for an invite link.'
const USED_INVITE = 'This invite link was already used or has expired. Ask for a new one.'
const googleSignIns = new Map<string, { verifier: string; expires: number }>()
const issuerSignIns = new Map<string, { verifier: string; nonce: string; expires: number; to: string }>()

export const teamService = {
  async setup(): Promise<Setup> {
    return {
      object: 'setup', open: !(await claimedOwner()), googleSignIn: settings.googleSignIn(), passwordReset: !!settings.smtp(),
      issuerSignIn: oidc.on(), cloudUrl: config.cloudUrl ?? null, updatesManaged: config.updatesManaged,
    }
  },

  async pinOwner(): Promise<void> {
    if (!config.ownerEmail || await db.selectFrom('person').select('id').where('role', '=', 'owner').executeTakeFirst()) return
    const owner = await db.insertInto('person').values({ id: newId('usr'), email: config.ownerEmail, role: 'owner' }).returningAll().executeTakeFirstOrThrow()
    emit({ name: 'setup.completed', actor: owner, target: { type: 'person', id: owner.id } })
  },

  async resetOwner({ password }: { password: string }): Promise<{ object: 'owner_reset'; url: string }> {
    const owner = await db.updateTable('person').set({ pass: await hashPassword(password) }).where('role', '=', 'owner').returning('id').executeTakeFirst()
    if (!owner) throw new HttpError(404, 'This install has no owner yet. Open it and create the owner account.')
    await db.deleteFrom('session').where('person_id', '=', owner.id).execute()
    await db.deleteFrom('password_reset').where('person_id', '=', owner.id).execute()
    emit({ name: 'owner.reset' })
    return { object: 'owner_reset', url: publicAddress() }
  },

  async createPerson(input: CreatePerson): Promise<{ person: Person; token: string }> {
    const person = 'inviteToken' in input ? await acceptInvite(input) : await claimOwner(input)
    emit({ name: 'person.joined', actor: person, target: { type: 'person', id: person.id, role: person.role } })
    return { person, token: await openSession(person.id) }
  },

  async createSession({ email, password }: { email: string; password: string }): Promise<{ session: Session; token: string }> {
    const row = await db.selectFrom('person').selectAll().where('email', '=', email).where('removed_at', 'is', null).executeTakeFirst()
    if (!(await checkPassword({ password, stored: row?.pass })) || !row) throw new HttpError(401, 'That email and password don\'t match. Try again.')
    return sessionOf({ person: personOf(row), token: await openSession(row.id) })
  },

  async endSession({ token }: { token: string | undefined }): Promise<void> {
    if (token) await db.deleteFrom('session').where('hash', '=', sha(token)).execute()
  },

  async me({ caller }: { caller: Caller }): Promise<Me> {
    const person = await db.selectFrom('person').selectAll().where('id', '=', caller.id).executeTakeFirstOrThrow()
    return { object: 'me', user: personOf(person), timeZone: settings.timeZone(), website: settings.website() ?? null, teamName: settings.teamName() ?? null }
  },

  async updateMe({ caller, name }: { caller: Caller; name: string }): Promise<Me> {
    await db.updateTable('person').set({ name }).where('id', '=', caller.id).execute()
    return teamService.me({ caller })
  },

  async listPeople(): Promise<Person[]> {
    return (await db.selectFrom('person').selectAll().where('removed_at', 'is', null).orderBy('created_at').execute()).map(personOf)
  },

  async updatePerson({ actor, id, role }: { actor: Caller; id: string; role: MemberRole }): Promise<Person> {
    requireAdmin(actor)
    const row = await db.updateTable('person').set({ role }).where('id', '=', id).where('role', '!=', 'owner').where('removed_at', 'is', null).returningAll().executeTakeFirst()
    if (!row) throw new HttpError(404, 'That person isn\'t on the team, or is the owner, whose role stays.')
    emit({ name: 'person.role_changed', actor, target: { type: 'person', id, role } })
    return personOf(row)
  },

  async deletePerson({ actor, id }: { actor: Caller; id: string }): Promise<Deleted<'person'>> {
    requireAdmin(actor)
    if (id === actor.id) throw new HttpError(403, 'You can\'t remove yourself.')
    const row = await db.transaction().execute(async (trx) => {
      const removed = await trx.updateTable('person').set({ removed_at: new Date(), pass: null }).where('id', '=', id).where('role', '!=', 'owner').where('removed_at', 'is', null).returning('id').executeTakeFirst()
      if (removed) await trx.deleteFrom('session').where('person_id', '=', id).execute()
      if (removed) await trx.deleteFrom('password_reset').where('person_id', '=', id).execute()
      return removed
    })
    if (!row) throw new HttpError(404, 'That person isn\'t on the team, or is the owner, who always stays.')
    emit({ name: 'person.removed', actor, target: { type: 'person', id } })
    return deleted({ id, object: 'person' })
  },

  async createInvite({ actor, role }: { actor: Caller; role: MemberRole }): Promise<Invite> {
    requireAdmin(actor)
    const token = newToken('ohi')
    const expiresAt = new Date(Date.now() + INVITE_DAYS * DAY_MS)
    await db.insertInto('invite').values({ hash: sha(token), role, created_by: actor.id, expires_at: expiresAt }).execute()
    await db.deleteFrom('invite').where('expires_at', '<', new Date()).execute()
    emit({ name: 'invite.created', actor, target: { type: 'invite', id: sha(token).slice(0, 12), role } })
    return { ...inviteOf({ hash: sha(token), role, expires_at: expiresAt }), link: `${publicAddress()}/invite/${token}` }
  },

  async getInvite({ token }: { token: string }): Promise<Invite> {
    const row = await db.selectFrom('invite').select(['hash', 'role', 'expires_at']).where('hash', '=', sha(token)).where('expires_at', '>', new Date()).executeTakeFirst()
    if (!row) throw new HttpError(410, USED_INVITE)
    return inviteOf(row)
  },

  // Pending links only: the token itself isn't stored, so a lost link is revoked and made again.
  async listInvites({ actor }: { actor: Caller }): Promise<Invite[]> {
    requireAdmin(actor)
    return (await db.selectFrom('invite').select(['hash', 'role', 'expires_at']).where('expires_at', '>', new Date()).orderBy('expires_at', 'desc').execute()).map(inviteOf)
  },

  async deleteInvite({ actor, id }: { actor: Caller; id: string }): Promise<Deleted<'invite'>> {
    requireAdmin(actor)
    const row = await db.deleteFrom('invite').where('hash', '=', id).returning('hash').executeTakeFirst()
    if (!row) throw new HttpError(404, 'That invite link was already used, revoked or has expired.')
    emit({ name: 'invite.revoked', actor, target: { type: 'invite', id: id.slice(0, 12) } })
    return deleted({ id, object: 'invite' })
  },

  async createPasswordReset({ email }: { email: string }): Promise<{ object: 'password_reset' }> {
    const server = settings.smtp()
    if (!server) throw new HttpError(409, 'This install can\'t send email. Ask the owner to reset your password.')
    const person = await db.selectFrom('person').select('id').where('email', '=', email).where('removed_at', 'is', null).executeTakeFirst()
    if (person) {
      const token = newToken('ohr')
      await db.insertInto('password_reset').values({ hash: sha(token), person_id: person.id, expires_at: new Date(Date.now() + RESET_MS) }).execute()
      await smtp.send({ server, to: email, subject: 'Reset your OpenHut password', text: `Open this link to pick a new password. It works once, for an hour.\n\n${publicAddress()}/reset?token=${token}\n\nIf you didn't ask for this, ignore this email.` })
    }
    return { object: 'password_reset' }
  },

  async finishPasswordReset({ token, password }: { token: string; password: string }): Promise<{ session: Session; token: string }> {
    const pass = await hashPassword(password)
    const person = await db.transaction().execute(async (trx) => {
      const reset = await trx.deleteFrom('password_reset').where('hash', '=', sha(token)).where('expires_at', '>', new Date()).returning('person_id').executeTakeFirst()
      if (!reset) throw new HttpError(410, 'This reset link was already used or has expired. Ask for a new one.')
      await trx.deleteFrom('session').where('person_id', '=', reset.person_id).execute()
      const person = await trx.updateTable('person').set({ pass }).where('id', '=', reset.person_id).where('removed_at', 'is', null).returningAll().executeTakeFirst()
      if (!person) throw new HttpError(410, 'This reset link was already used or has expired. Ask for a new one.')
      return person
    })
    return sessionOf({ person: personOf(person), token: await openSession(person.id) })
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
    const person = email && await db.selectFrom('person').select('id').where('email', '=', email).where('removed_at', 'is', null).executeTakeFirst()
    if (!person) throw new HttpError(403, `${email ?? 'That Google account'} isn't on this team. Ask for an invite with that email.`)
    await keepPicture({ personId: person.id, picture })
    return openSession(person.id)
  },
}

export const issuerRedirectUri = (): string => `${publicAddress()}/api/oidc-sign-in/callback`

export const issuerSignIn = {
  async begin({ to = '/' }: { to?: string } = {}): Promise<{ url: string; state: string }> {
    const back = returnPath(to)
    const [state, verifier, nonce] = [18, 32, 18].map((size) => randomBytes(size).toString('base64url'))
    for (const [key, each] of issuerSignIns) if (each.expires < Date.now() || issuerSignIns.size > MAX_PENDING) issuerSignIns.delete(key)
    issuerSignIns.set(state, { verifier, nonce, expires: Date.now() + SIGN_IN_MS, to: back })
    return { url: await oidc.signInUrl({ audience: publicAddress(), redirectUri: issuerRedirectUri(), state, nonce, verifier }), state }
  },

  async finish({ state, code, browserState }: { state: string; code: string; browserState: string | undefined }): Promise<{ token: string; to: string }> {
    const pending = issuerSignIns.get(state)
    issuerSignIns.delete(state)
    if (!pending || pending.expires < Date.now() || state !== browserState) throw new HttpError(400, 'That sign-in expired. Try again.')
    const { email, picture } = await oidc.signedIn({ audience: publicAddress(), redirectUri: issuerRedirectUri(), code, nonce: pending.nonce, verifier: pending.verifier })
    const person = await db.selectFrom('person').select('id').where('email', '=', email.toLowerCase()).where('removed_at', 'is', null).executeTakeFirst()
    if (!person) throw new HttpError(403, `${email} isn't on this team. Ask for an invite with that email.`)
    await keepPicture({ personId: person.id, picture })
    return { token: await openSession(person.id), to: pending.to }
  },
}

export function returnPath(to: string): string {
  const base = basePath()
  const path = base && to.startsWith(`${base}/`) ? to.slice(base.length) : to
  if (path.length > 500 || !/^\/(?![/\\])[^\s\\]*$/.test(path)) throw new HttpError(400, 'Send a path on this install to come back to, like /agents.', { param: 'to' })
  return path
}

export const googleRedirectUri = (): string => `${publicAddress()}/api/google-sign-in/callback`

async function claimedOwner(): Promise<boolean> {
  if (config.ownerEmail) return !!(await db.selectFrom('person').select('id').where('role', '=', 'owner').executeTakeFirst())
  return !!(await db.selectFrom('person').select('id').where('role', '=', 'owner').where('pass', 'is not', null).executeTakeFirst())
}

async function claimOwner({ address, email, password }: { address?: string; email: string; password: string }): Promise<Person> {
  if (config.ownerEmail) throw new HttpError(409, HAS_OWNER)
  const origin = address ? checkAddress(address) : undefined
  const pass = await hashPassword(password)
  const owner = await db.transaction().execute(async (trx) => {
    const current = await trx.selectFrom('person').select(['id', 'pass']).where('role', '=', 'owner').executeTakeFirst()
    if (current?.pass) throw new HttpError(409, HAS_OWNER)
    if (current) return trx.updateTable('person').set({ email, pass }).where('id', '=', current.id).returningAll().executeTakeFirstOrThrow()
    return trx.insertInto('person').values({ id: newId('usr'), email, pass, role: 'owner' }).returningAll().executeTakeFirstOrThrow()
  }).catch(async (err: unknown) => {
    if (!isUniqueViolation(err)) throw err
    throw await claimedOwner() ? new HttpError(409, HAS_OWNER) : new HttpError(409, 'Someone on the team already uses that email. Use another one.', { param: 'email' })
  })
  if (origin) await saveAddress(origin)
  emit({ name: 'setup.completed', actor: owner, target: { type: 'person', id: owner.id } })
  return personOf(owner)
}

async function acceptInvite({ inviteToken, name, email, password }: { inviteToken: string; name: string; email: string; password: string }): Promise<Person> {
  const pass = await hashPassword(password)
  return db.transaction().execute(async (trx) => {
    const invite = await trx.deleteFrom('invite').where('hash', '=', sha(inviteToken)).where('expires_at', '>', new Date()).returning('role').executeTakeFirst()
    if (!invite) throw new HttpError(410, USED_INVITE)
    // A removed person keeps their row (history points at it); free the email so they can be invited back as a new person.
    await trx.updateTable('person').set({ email: sql<string>`id || ':' || email` }).where('email', '=', email).where('removed_at', 'is not', null).execute()
    const person = await trx.insertInto('person').values({ id: newId('usr'), email, name, pass, role: invite.role }).returningAll().executeTakeFirstOrThrow()
    return personOf(person)
  }).catch((err: unknown) => { throw isUniqueViolation(err) ? new HttpError(409, 'That email already has an account here, or had one. Use another one, or sign in.', { param: 'email' }) : err })
}

async function openSession(personId: string): Promise<string> {
  const token = newToken('ohs')
  await db.insertInto('session').values({ hash: sha(token), person_id: personId, expires_at: new Date(Date.now() + SESSION_DAYS * DAY_MS) }).execute()
  await db.deleteFrom('session').where('expires_at', '<', new Date()).execute()
  return token
}

function sessionOf({ person, token }: { person: Person; token: string }): { session: Session; token: string } {
  return { session: { id: sha(token).slice(0, 16), object: 'session', person, expiresAt: new Date(Date.now() + SESSION_DAYS * DAY_MS).toISOString() }, token }
}

// ponytail: created is derived from the fixed lifetime, so the invite table needs no created_at.
function inviteOf(row: { hash: string; role: MemberRole; expires_at: Date | string }): Invite {
  const expires = new Date(row.expires_at)
  return { id: row.hash, object: 'invite', role: row.role, createdAt: new Date(expires.getTime() - INVITE_DAYS * DAY_MS).toISOString(), expiresAt: expires.toISOString() }
}

export function pictureOf(value: unknown): string | undefined {
  return typeof value === 'string' && value.length <= 2000 && /^https:\/\/[^\s"'<>]+$/.test(value) ? value : undefined
}

async function keepPicture({ personId, picture }: { personId: string; picture: unknown }): Promise<void> {
  const url = pictureOf(picture)
  if (url) await db.updateTable('person').set({ picture: url }).where('id', '=', personId).execute()
}

function personOf(row: Selectable<Database['person']>): Person {
  return { id: row.id, object: 'person', email: row.email, name: row.name || row.email.split('@')[0] || row.email, ...row.picture ? { picture: row.picture } : {}, role: row.role, joinedAt: new Date(row.created_at).toISOString() }
}
