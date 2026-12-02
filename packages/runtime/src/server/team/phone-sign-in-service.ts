import type { Deleted } from '@openhut/common/api.ts'
import type { Phone, PhoneSignIn } from '@openhut/common/team/phone.ts'
import { publicAddress } from '../platform/address.ts'
import { db } from '../platform/db.ts'
import { emit } from '../platform/events.ts'
import { HttpError } from '../platform/http-error.ts'
import { deleted } from '../platform/responses.ts'
import { newToken, sha } from '../platform/secrets.ts'
import { SESSION_DAYS, type Caller } from './identity.ts'

export const PHONE_CODE_MS = 5 * 60_000
const USED = 'This code expired or was already used. Make a new one in Settings › Phone.'

export const phoneSignInService = {
  async create({ actor }: { actor: Caller }): Promise<PhoneSignIn> {
    const token = newToken('ohp')
    const expiresAt = new Date(Date.now() + PHONE_CODE_MS)
    await db.deleteFrom('phone_sign_in').where('person_id', '=', actor.id).where('session_hash', 'is', null).execute()
    await db.updateTable('phone_sign_in').set({ expires_at: new Date() }).where('person_id', '=', actor.id).where('expires_at', '>', new Date()).execute()
    await db.insertInto('phone_sign_in').values({ hash: sha(token), person_id: actor.id, expires_at: expiresAt }).execute()
    return { object: 'phone_sign_in', url: `${publicAddress()}/api/phone-sign-ins/${token}`, expiresAt: expiresAt.toISOString(), expiresIn: PHONE_CODE_MS / 1000 }
  },

  async redeem({ token, userAgent }: { token: string; userAgent: string | undefined }): Promise<string> {
    const session = newToken('ohs')
    const personId = await db.transaction().execute(async (trx) => {
      const row = await trx.updateTable('phone_sign_in as c').set({ session_hash: sha(session), device: deviceOf(userAgent), signed_in_at: new Date() })
        .where('c.hash', '=', sha(token)).where('c.session_hash', 'is', null).where('c.expires_at', '>', new Date())
        .where(({ exists, selectFrom }) => exists(selectFrom('person as p').select('p.id').whereRef('p.id', '=', 'c.person_id').where('p.removed_at', 'is', null)))
        .returning('c.person_id').executeTakeFirst()
      if (!row) throw new HttpError(410, USED)
      await trx.insertInto('session').values({ hash: sha(session), person_id: row.person_id, expires_at: new Date(Date.now() + SESSION_DAYS * 86_400_000) }).execute()
      return row.person_id
    })
    emit({ name: 'phone.signed_in', actor: { id: personId }, target: { type: 'person', id: personId } })
    return session
  },

  async list({ actor }: { actor: Caller }): Promise<Phone[]> {
    const rows = await db.selectFrom('phone_sign_in as c').innerJoin('session as s', 's.hash', 'c.session_hash').select(['c.hash', 'c.device', 'c.signed_in_at'])
      .where('c.person_id', '=', actor.id).where('s.expires_at', '>', new Date()).orderBy('c.signed_in_at', 'desc').execute()
    return rows.map((row) => ({ id: row.hash, object: 'phone', device: row.device ?? 'Phone', signedInAt: new Date(row.signed_in_at ?? 0).toISOString() }))
  },

  async remove({ actor, id }: { actor: Caller; id: string }): Promise<Deleted<'phone'>> {
    const row = await db.deleteFrom('phone_sign_in').where('person_id', '=', actor.id).where('hash', '=', id).where('session_hash', 'is not', null).returning('session_hash').executeTakeFirst()
    if (!row?.session_hash) throw new HttpError(404, 'That phone is already signed out.')
    await db.deleteFrom('session').where('hash', '=', row.session_hash).execute()
    return deleted({ id, object: 'phone' })
  },
}

export function deviceOf(userAgent: string | undefined): string {
  if (/iPad/.test(userAgent ?? '')) return 'iPad'
  if (/iPhone/.test(userAgent ?? '')) return 'iPhone'
  if (/Android/.test(userAgent ?? '')) return 'Android phone'
  return 'Phone'
}
