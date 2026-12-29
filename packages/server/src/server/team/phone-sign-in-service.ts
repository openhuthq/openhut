import type { Deleted } from '@openhut/common/api.ts'
import type { Phone, PhoneSignIn } from '@openhut/common/team/phone.ts'
import { publicAddress } from '../platform/address.ts'
import { db } from '../platform/db.ts'
import { emit } from '../platform/events.ts'
import { HttpError } from '../platform/http-error.ts'
import { deleted } from '../platform/responses.ts'
import { newId, newToken, sha } from '../platform/secrets.ts'
import { accountOf, isAdmin, openSession, type Caller } from './identity.ts'

export const PHONE_CODE_MS = 5 * 60_000
// A review code (for App Review, or a demo) lasts days and signs in again and again, until it expires or a new review code replaces it.
const REVIEW = '{"review":true}'
const USED = 'This code expired or was already used. Make a new one in Settings › Phone.'

export const phoneSignInService = {
  async create({ actor, days }: { actor: Caller; days?: number }): Promise<PhoneSignIn> {
    if (days && !isAdmin(actor)) throw new HttpError(403, 'Only an owner or admin can make a review code.')
    const ms = days ? days * 86_400_000 : PHONE_CODE_MS
    const token = newToken('ohp')
    const expiresAt = new Date(Date.now() + ms)
    await db.deleteFrom('code').where('kind', '=', 'phone').where('member_id', '=', actor.id).where('data', days ? '=' : '!=', REVIEW).execute()
    await db.insertInto('code').values({ id: newId('phc'), kind: 'phone', token_hash: sha(token), member_id: actor.id, expires_at: expiresAt, ...(days ? { data: REVIEW } : {}) }).execute()
    return { object: 'phone_sign_in', url: `${publicAddress()}/api/phone-codes/${token}`, expiresAt: expiresAt.toISOString(), expiresIn: ms / 1000 }
  },

  async redeem({ token, userAgent }: { token: string; userAgent: string | undefined }): Promise<string> {
    const found = await db.selectFrom('code').select(['id', 'member_id', 'data']).where('kind', '=', 'phone').where('token_hash', '=', sha(token)).where('expires_at', '>', new Date()).executeTakeFirst()
    const code = found?.data === REVIEW ? found : found && await db.deleteFrom('code').where('id', '=', found.id).returning('member_id').executeTakeFirst()
    const member = code?.member_id && await db.selectFrom('member').select(['id', 'account_id']).where('id', '=', code.member_id).where('removed_at', 'is', null).executeTakeFirst()
    if (!member) throw new HttpError(410, USED)
    const session = await openSession({ accountId: member.account_id, device: deviceOf(userAgent) })
    emit({ name: 'phone.signed_in', actor: { id: member.id }, target: { type: 'person', id: member.id } })
    return session
  },

  async list({ actor }: { actor: Caller }): Promise<Phone[]> {
    const rows = await db.selectFrom('session').select(['id', 'device', 'created_at']).where('account_id', '=', await accountOf(actor.id)).where('device', 'is not', null)
      .where('expires_at', '>', new Date()).orderBy('created_at', 'desc').execute()
    return rows.map((row) => ({ id: row.id, object: 'phone', device: row.device ?? 'Phone', signedInAt: new Date(row.created_at).toISOString() }))
  },

  async remove({ actor, id }: { actor: Caller; id: string }): Promise<Deleted<'phone'>> {
    const row = await db.deleteFrom('session').where('account_id', '=', await accountOf(actor.id)).where('id', '=', id).where('device', 'is not', null).returning('id').executeTakeFirst()
    if (!row) throw new HttpError(404, 'That phone is already signed out.')
    return deleted({ id, object: 'phone' })
  },
}

export function deviceOf(userAgent: string | undefined): string {
  if (/iPad/.test(userAgent ?? '')) return 'iPad'
  if (/iPhone|CFNetwork/.test(userAgent ?? '')) return 'iPhone'
  if (/Android|okhttp/.test(userAgent ?? '')) return 'Android phone'
  return 'Phone'
}
