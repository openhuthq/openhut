import type { Deleted } from '@openhut/common/api.ts'
import type { CreatePerson, Invite, Me, MemberRole, Person, Session, Setup, UpdateMe } from '@openhut/common/team/team.ts'
import { config } from '../platform/config.ts'
import { basePath, checkAddress, publicAddress, saveAddress } from '../platform/address.ts'
import { mcpApps } from '../remote/apps-service.ts'
import { db, isUniqueViolation } from '../platform/db.ts'
import { emit } from '../platform/events.ts'
import { HttpError } from '../platform/http-error.ts'
import { deleted } from '../platform/responses.ts'
import { checkPassword, hashPassword, newId, newToken, sha } from '../platform/secrets.ts'
import { track } from '../platform/track.ts'
import { settings } from '../platform/settings.ts'
import { orgScope, updatable } from '../platform/org-scope.ts'
import { smtp } from '../integrations/smtp/smtp.ts'
import { emails } from '../integrations/smtp/templates.ts'
import { accountOf, isAdmin, openSession, requireAdmin, SESSION_DAYS, type Caller } from './identity.ts'
import { allowsEmail, DOMAIN_DENIED, mailServer } from './auth.ts'
import { teamName } from './team-name.ts'

export { googleRedirectUri } from './auth.ts'

const DAY_MS = 86_400_000
const INVITE_DAYS = 7
const RESET_MS = 60 * 60_000
const HAS_OWNER = 'This install already has an owner. Sign in, or ask them for an invite link.'
const USED_INVITE = 'This invite has expired or was already used. Ask for a new one.'
const ALREADY_IN = 'You\'re already on this team. Open OpenHut to carry on.'

function requireDomain(email: string): void {
  if (!allowsEmail(email)) throw new HttpError(403, DOMAIN_DENIED, { param: 'email' })
}

function requirePasswordSignIn(): void {
  if (config.cloud || !settings.signIn().password) throw new HttpError(403, 'Password sign-in is off. Go back and sign in another way.')
}

export const teamService = {
  async setup(): Promise<Setup> {
    const signIn = settings.signIn()
    const emailSignIn = !!mailServer()
    const passwordSignIn = !config.cloud && signIn.password
    return {
      object: 'setup', open: !(await claimedOwner()), googleSignIn: signIn.google,
      passwordSignIn, emailSignIn, passwordReset: passwordSignIn && emailSignIn,
      cloudUrl: config.cloud ?? null, updatesManaged: !!config.cloud, push: !!config.apns, stableBase: config.cloud ? `/${orgScope.current()}` : '',
    }
  },

  async resetOwner({ password }: { password: string }): Promise<{ object: 'owner_reset'; url: string }> {
    const owner = await db.selectFrom('member').select('account_id').where('role', '=', 'owner').executeTakeFirst()
    if (!owner) throw new HttpError(404, 'This install has no owner yet. Open it and create the owner account.')
    await setPassword({ accountId: owner.account_id, password })
    await db.deleteFrom('session').where('account_id', '=', owner.account_id).execute()
    await turnOffTwoFactor(owner.account_id)
    await db.deleteFrom('code').where('kind', '=', 'password_reset').execute()
    emit({ name: 'owner.reset' })
    return { object: 'owner_reset', url: publicAddress() }
  },

  async createPerson({ input, accountId }: { input: CreatePerson; accountId?: string }): Promise<{ person: Person; token?: string }> {
    const { person, proven } = 'inviteToken' in input ? await acceptInvite({ ...input, accountId }) : { person: await claimOwner(input), proven: true }
    emit({ name: 'person.joined', actor: person, target: { type: 'person', id: person.id, role: person.role } })
    // An invite adds membership. A session needs a new account or the account's own password; Google or an email link prove the rest.
    if (!proven) return { person }
    return { person, token: await openSession({ accountId: await accountOf(person.id) }) }
  },

  async me({ caller }: { caller: Caller }): Promise<Me> {
    const row = await peopleQuery().where('m.id', '=', caller.id).executeTakeFirstOrThrow()
    const team = config.cloud && row.role === 'owner' ? await db.selectFrom('org').select('needs_model').where('id', '=', orgScope.current()).executeTakeFirst() : undefined
    return { object: 'me', ...team?.needs_model && { needsModel: true }, user: personOf(row), canUpdate: row.role === 'owner' && updatable(), timeZone: settings.timeZone(), website: settings.website() ?? null, teamName: await teamName() ?? null }
  },

  async updateMe({ caller, patch: { name, needsModel } }: { caller: Caller; patch: UpdateMe }): Promise<Me> {
    if (name) {
      await db.updateTable('account').set({ name }).where('id', '=', await accountOf(caller.id)).execute()
      emit({ name: 'person.renamed', actor: caller, target: { type: 'person', id: caller.id } })
    }
    if (needsModel === false && caller.role === 'owner') await db.updateTable('org').set({ needs_model: false }).where('id', '=', orgScope.current()).execute()
    return teamService.me({ caller })
  },

  async listPeople({ actor }: { actor?: Caller } = {}): Promise<Person[]> {
    const showTwoFactor = (row: PersonRow) => !actor || isAdmin(actor) || row.id === actor.id
    return (await peopleQuery().where('m.removed_at', 'is', null).orderBy('m.created_at').execute()).map((row) => personOf(row, { includeTwoFactor: showTwoFactor(row) }))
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
    const row = await db.updateTable('member').set({ removed_at: new Date() }).where('id', '=', id).where('role', '!=', 'owner').where('removed_at', 'is', null).returning('account_id').executeTakeFirst()
    if (!row) throw new HttpError(404, 'That person isn\'t on the team, or is the owner, who always stays.')
    await db.deleteFrom('code').where('member_id', '=', id).execute()
    await mcpApps.cut({ memberId: id })
    await db.deleteFrom('session').where('account_id', '=', row.account_id).execute()
    emit({ name: 'person.removed', actor, target: { type: 'person', id } })
    return deleted({ id, object: 'person' })
  },

  async createInvite({ actor, role, email }: { actor: Caller; role: MemberRole; email?: string }): Promise<Invite> {
    requireAdmin(actor)
    if (email) requireDomain(email)
    const server = email ? mailServer() : undefined
    if (email && !server) throw new HttpError(409, 'This install can\'t send email. Copy the invite link instead.', { param: 'email' })
    if (email && await peopleQuery().where('a.email', '=', email).where('m.removed_at', 'is', null).executeTakeFirst()) throw new HttpError(409, `${email} is already on the team.`, { param: 'email' })
    const token = newToken('ohi')
    const id = newId('inv')
    const expiresAt = new Date(Date.now() + INVITE_DAYS * DAY_MS)
    const link = `${publicAddress()}/invite/${token}`
    const data = JSON.stringify({ role, ...email && { email } })
    if (server && email) await smtp.send({ server, to: email, ...emails.invite({ inviter: await nameOf(actor.id) ?? actor.email, team: await teamName(), url: link }) })
    await db.insertInto('code').values({ id, kind: 'invite', token_hash: sha(token), member_id: actor.id, data, expires_at: expiresAt }).execute()
    await db.deleteFrom('code').where('expires_at', '<', new Date()).execute()
    emit({ name: 'invite.created', actor, target: { type: 'invite', id, role } })
    return { ...inviteOf({ id, data, expires_at: expiresAt }), link }
  },

  async resetTwoFactor({ actor, id }: { actor: Caller; id: string }): Promise<Person> {
    requireAdmin(actor)
    const member = await peopleQuery().where('m.id', '=', id).where('m.removed_at', 'is', null).executeTakeFirst()
    if (!member) throw new HttpError(404, 'That person isn\'t on the team.')
    if (member.role === 'owner' && actor.id !== id) throw new HttpError(403, 'Only the owner can turn off their own two-factor.')
    await turnOffTwoFactor(member.account_id)
    emit({ name: 'person.two_factor_reset', actor, target: { type: 'person', id } })
    return personOf({ ...member, two_factor_enabled: false })
  },

  async getInvite({ token }: { token: string }): Promise<Invite> {
    const row = await db.selectFrom('code').select(['id', 'data', 'expires_at', 'member_id']).where('kind', '=', 'invite').where('token_hash', '=', sha(token)).where('expires_at', '>', new Date()).executeTakeFirst()
    if (!row) throw new HttpError(410, USED_INVITE)
    const [team, invitedBy] = await Promise.all([teamName(), row.member_id ? nameOf(row.member_id) : undefined])
    return { ...inviteOf(row), ...team && { team }, ...invitedBy && { invitedBy } }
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
    requirePasswordSignIn()
    requireDomain(email)
    const server = mailServer()
    if (!server) throw new HttpError(409, 'This install can\'t send email. Ask the owner to reset your password.')
    const member = await peopleQuery().where('a.email', '=', email).where('m.removed_at', 'is', null).executeTakeFirst()
    if (member) {
      const token = newToken('ohr')
      await db.insertInto('code').values({ id: newId('rst'), kind: 'password_reset', token_hash: sha(token), member_id: member.id, expires_at: new Date(Date.now() + RESET_MS) }).execute()
      await smtp.send({ server, to: email, ...emails.passwordReset(`${publicAddress()}/reset?token=${token}`) })
    }
    return { object: 'password_reset' }
  },

  async finishPasswordReset({ token, password }: { token: string; password: string }): Promise<{ session: Session; token: string }> {
    requirePasswordSignIn()
    const reset = await db.deleteFrom('code').where('kind', '=', 'password_reset').where('token_hash', '=', sha(token)).where('expires_at', '>', new Date()).returning('member_id').executeTakeFirst()
    const member = reset?.member_id && await peopleQuery().where('m.id', '=', reset.member_id).where('m.removed_at', 'is', null).executeTakeFirst()
    if (!member) throw new HttpError(410, 'This reset link was already used or has expired. Ask for a new one.')
    requireDomain(member.email)
    await setPassword({ accountId: member.account_id, password })
    await db.deleteFrom('session').where('account_id', '=', member.account_id).execute()
    return sessionOf({ person: personOf(member), token: await openSession({ accountId: member.account_id }) })
  },

}

export function returnPath(to: string): string {
  const base = basePath()
  const path = base && to.startsWith(`${base}/`) ? to.slice(base.length) : to
  if (path.length > 500 || !/^\/(?![/\\])[^\s\\]*$/.test(path)) throw new HttpError(400, 'Send a path on this install to come back to, like /bots.', { param: 'to' })
  return path
}

const peopleQuery = () => db.selectFrom('member as m').innerJoin('account as a', 'a.id', 'm.account_id')
  .select(['m.id', 'm.account_id', 'm.role', 'm.created_at', 'm.removed_at', 'a.email', 'a.name', 'a.picture', 'a.two_factor_enabled'])

type PersonRow = { id: string; account_id: string; role: Person['role']; created_at: Date; email: string; name: string; picture: string | null; two_factor_enabled?: boolean }

async function accountPerson(accountId: string): Promise<Person> {
  const account = await db.selectFrom('account').selectAll().where('id', '=', accountId).executeTakeFirstOrThrow()
  return personOf({ ...account, id: accountId, account_id: accountId, role: 'member' })
}

async function claimedOwner(): Promise<boolean> {
  return !!(await db.selectFrom('member').select('id').where('role', '=', 'owner').executeTakeFirst())
}

async function claimOwner({ address, teamName, email, password }: { address?: string; teamName?: string; email: string; password: string }): Promise<Person> {
  if (config.cloud) throw new HttpError(409, HAS_OWNER)
  const origin = address ? checkAddress(address) : undefined
  const pass = await hashPassword(password)
  const id = await db.transaction().execute(async (trx) => {
    if (await trx.selectFrom('member').select('id').where('role', '=', 'owner').executeTakeFirst()) throw new HttpError(409, HAS_OWNER)
    const account = await trx.insertInto('account').values({ id: newId('acc'), email, email_verified: true }).returning('id').executeTakeFirstOrThrow()
    await trx.insertInto('auth_account').values(credential({ accountId: account.id, pass })).execute()
    return (await trx.insertInto('member').values({ id: newId('usr'), account_id: account.id, role: 'owner' }).returning('id').executeTakeFirstOrThrow()).id
  }).catch(async (err: unknown) => {
    if (!isUniqueViolation(err)) throw err
    throw await claimedOwner() ? new HttpError(409, HAS_OWNER) : new HttpError(409, 'Someone already uses that email. Use another one.', { param: 'email' })
  })
  if (origin) await saveAddress(origin)
  if (teamName) await settings.setTeamName(teamName)
  await settings.setSharing(true)
  await track.identify({ startup: true })
  const owner = personOf(await peopleQuery().where('m.id', '=', id).executeTakeFirstOrThrow())
  emit({ name: 'setup.completed', actor: owner, target: { type: 'person', id } })
  return owner
}

async function acceptInvite({ inviteToken, name, email, password, accountId }: { inviteToken: string; name: string; email: string; password?: string; accountId?: string }): Promise<{ person: Person; proven: boolean }> {
  if (config.cloud && !accountId) throw new HttpError(401, 'Sign in to OpenHut Cloud and open this invite again.')
  const joiningEmail = accountId ? (await db.selectFrom('account').select('email').where('id', '=', accountId).executeTakeFirstOrThrow()).email : email
  requireDomain(joiningEmail)
  if (!accountId) {
    if (password) requirePasswordSignIn()
    else if (settings.signIn().password) throw new HttpError(400, 'Pick a password to join.', { param: 'password' })
  }
  const joined = await db.transaction().execute(async (trx) => {
    const invite = await trx.deleteFrom('code').where('kind', '=', 'invite').where('token_hash', '=', sha(inviteToken)).where('expires_at', '>', new Date()).returning('data').executeTakeFirst()
    if (!invite) throw new HttpError(410, USED_INVITE)
    const invited = (JSON.parse(invite.data) as { email?: string }).email
    if (invited && invited !== joiningEmail) throw new HttpError(400, `This invite is for ${invited}. Use that email, or ask for a new link.`, { param: 'email' })
    const existing = accountId ? undefined : await trx.selectFrom('account').leftJoin('auth_account as c', (join) => join.onRef('c.user_id', '=', 'account.id').on('c.provider_id', '=', 'credential'))
      .select(['account.id', 'c.password']).where('email', '=', email).executeTakeFirst()
    const created = accountId ?? existing?.id ? undefined : (await trx.insertInto('account').values({ id: newId('acc'), email, name, email_verified: invited === email }).returning('id').executeTakeFirstOrThrow()).id
    if (created && password) await trx.insertInto('auth_account').values(credential({ accountId: created, pass: await hashPassword(password) })).execute()
    const account = accountId ?? existing?.id ?? created!
    if (await trx.selectFrom('member').select('id').where('account_id', '=', account).where('removed_at', 'is', null).executeTakeFirst()) throw new HttpError(409, ALREADY_IN)
    const id = (await trx.insertInto('member').values({ id: newId('usr'), account_id: account, role: roleOf(invite.data) }).returning('id').executeTakeFirstOrThrow()).id
    return { id, proven: !!password && (!!created || await checkPassword({ password, stored: existing?.password })) }
  }).catch((err: unknown) => { throw isUniqueViolation(err) ? new HttpError(409, ALREADY_IN) : err })
  return { person: personOf(await peopleQuery().where('m.id', '=', joined.id).executeTakeFirstOrThrow()), proven: joined.proven }
}

const credential = ({ accountId, pass }: { accountId: string; pass: string }) => ({ id: newId('aac'), account_id: accountId, provider_id: 'credential', user_id: accountId, password: pass })

async function setPassword({ accountId, password }: { accountId: string; password: string }): Promise<void> {
  await db.insertInto('auth_account').values(credential({ accountId, pass: await hashPassword(password) }))
    .onConflict((oc) => oc.columns(['provider_id', 'account_id']).doUpdateSet((eb) => ({ password: eb.ref('excluded.password'), updated_at: new Date() }))).execute()
  for (const { id } of await db.selectFrom('member').select('id').where('account_id', '=', accountId).execute()) await mcpApps.cut({ memberId: id })
}

async function turnOffTwoFactor(accountId: string): Promise<void> {
  await db.deleteFrom('two_factor').where('user_id', '=', accountId).execute()
  await db.updateTable('account').set({ two_factor_enabled: false }).where('id', '=', accountId).execute()
}

function roleOf(data: string): MemberRole {
  return (JSON.parse(data) as { role?: MemberRole }).role === 'admin' ? 'admin' : 'member'
}

function sessionOf({ person, token }: { person: Person; token: string }): { session: Session; token: string } {
  return { session: { id: sha(token).slice(0, 16), object: 'session', person, expiresAt: new Date(Date.now() + SESSION_DAYS * DAY_MS).toISOString() }, token }
}

async function nameOf(memberId: string): Promise<string | undefined> {
  const person = await peopleQuery().where('m.id', '=', memberId).executeTakeFirst()
  return person && (person.name || person.email)
}

function inviteOf(row: { id: string; data: string; expires_at: Date | string }): Invite {
  const expires = new Date(row.expires_at)
  const { email } = JSON.parse(row.data) as { email?: string }
  return { id: row.id, object: 'invite', role: roleOf(row.data), ...email && { email }, createdAt: new Date(expires.getTime() - INVITE_DAYS * DAY_MS).toISOString(), expiresAt: expires.toISOString() }
}

export function pictureOf(value: unknown): string | undefined {
  return typeof value === 'string' && value.length <= 2000 && /^https:\/\/[^\s"'<>]+$/.test(value) ? value : undefined
}


function personOf(row: PersonRow, { includeTwoFactor = true }: { includeTwoFactor?: boolean } = {}): Person {
  return { id: row.id, object: 'person', email: row.email, name: row.name || row.email.split('@')[0] || row.email, ...row.picture ? { picture: row.picture } : {}, ...includeTwoFactor && row.two_factor_enabled && { twoFactor: true }, role: row.role, joinedAt: new Date(row.created_at).toISOString() }
}
