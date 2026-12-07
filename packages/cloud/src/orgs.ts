import { randomUUID } from 'node:crypto'
import { sql } from 'kysely'
import { config, rules } from './config.ts'
import { db } from './db.ts'
import { deps } from './deps.ts'
import { machines, orgAddress } from './machines.ts'
import { random, seal, sha256 } from './secrets.ts'
import { sync } from './sync.ts'

export class Refusal extends Error {
  readonly status: number
  readonly code: string
  constructor({ status, code, message }: { status: number; code: string; message: string }) {
    super(message)
    this.status = status
    this.code = code
  }
}

const SLUG = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/
const FREE_MAIL = new Set(['gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com', 'yahoo.com', 'ymail.com', 'icloud.com', 'me.com', 'mac.com',
  'aol.com', 'proton.me', 'protonmail.com', 'pm.me', 'gmx.com', 'gmx.de', 'gmx.net', 'web.de', 'mail.com', 'hey.com', 'fastmail.com', 'zoho.com', 'yandex.com', 'yandex.ru', 'qq.com', '163.com'])
const SECOND_LEVEL = new Set(['co', 'com', 'org', 'net', 'ac', 'gov', 'edu'])

export function slugReason(slug: string): 'invalid' | 'reserved' | null {
  if (!SLUG.test(slug) || slug.includes('--')) return 'invalid'
  return rules.reserved.includes(slug) ? 'reserved' : null
}

export function slugProblem(slug: string): string | null {
  const reason = slugReason(slug)
  if (reason === 'invalid') return 'Use 3 to 40 lowercase letters, numbers and dashes, starting and ending with a letter or number.'
  return reason ? 'That address is taken. Pick another.' : null
}

export function normalSlug(text: string): string {
  return text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '')
}

export function slugFrom(name: string): string {
  const base = normalSlug(name).slice(0, 36).replace(/-+$/, '')
  return base.length >= 3 ? base : `${base ? `${base}-` : ''}org`
}

export function suggestedName({ email, name }: { email: string; name: string | null }): string {
  const [local = '', domain = ''] = email.toLowerCase().split('@')
  if (domain && !FREE_MAIL.has(domain)) {
    const labels = domain.split('.')
    const at = labels.length >= 3 && SECOND_LEVEL.has(labels.at(-2)!) ? labels.length - 3 : labels.length - 2
    const word = labels[Math.max(0, at)]!
    return word.charAt(0).toUpperCase() + word.slice(1)
  }
  const given = (name?.trim().split(/\s+/)[0] || local.split(/[._+-]/)[0] || 'My').replace(/^./, (first) => first.toUpperCase())
  return `${given}’s team`
}

async function slugTaken(slug: string): Promise<boolean> {
  return Boolean(await db.selectFrom('org').select('id').where('slug', '=', slug).executeTakeFirst())
}

export async function freeSlug(name: string): Promise<string | null> {
  const base = slugFrom(name)
  for (let n = 1; n <= 20; n++) {
    const slug = n === 1 ? base : `${base}-${n}`
    if (!slugReason(slug) && !(await slugTaken(slug))) return slug
  }
  return null
}

export async function slugCheck(text: string): Promise<{ slug: string; available: boolean; reason?: 'taken' | 'reserved' | 'invalid' }> {
  const slug = normalSlug(text)
  const reason = slugReason(slug) ?? (await slugTaken(slug) ? 'taken' : null)
  return reason ? { slug, available: false, reason } : { slug, available: true }
}

export type OrgRow = { id: string; slug: string; name: string; owner: boolean; address: string }

export const orgs = {
  async create({ person, slug, name }: { person: string; slug: string; name: string }): Promise<OrgRow> {
    const who = await db.selectFrom('person').select(['approved']).where('id', '=', person).executeTakeFirstOrThrow()
    if (!who.approved) throw new Refusal({ status: 403, code: 'waitlist', message: 'You’re on the waitlist. You can create organizations once we let you in.' })
    const problem = slugProblem(slug)
    if (problem) throw new Refusal({ status: 400, code: slugReason(slug)!, message: problem })
    const trimmed = name.trim().slice(0, 60) || slug
    const id = randomUUID()
    await db.transaction().execute(async (tx) => {
      await sql`select id from person where id = ${person} for update`.execute(tx)
      const owned = await tx.selectFrom('org').select(sql<string>`count(*)`.as('n')).where('owner_id', '=', person).where('deleted_at', 'is', null).executeTakeFirstOrThrow()
      if (Number(owned.n) >= rules.maxOwnedOrgs) throw new Refusal({ status: 409, code: 'limit', message: `You can own ${rules.maxOwnedOrgs} organizations. Delete one to make another.` })
      const taken = await tx.selectFrom('org').select('id').where('slug', '=', slug).executeTakeFirst()
      if (taken) throw new Refusal({ status: 409, code: 'taken', message: 'That address is taken. Pick another.' })
      await tx.insertInto('org').values({ id, slug, name: trimmed, owner_id: person, deleted_at: null, admin_token_sealed: null, admin_token_hash: null, key_hash: null, active_at: null }).execute()
      await tx.insertInto('machine').values({ org_id: id, secret_sealed: seal(random()), bootstrap_sealed: seal(random()), state: 'waking' }).execute()
    })
    return { id, slug, name: trimmed, owner: true, address: orgAddress(slug) }
  },

  async createNamed({ person, name }: { person: string; name: string }): Promise<OrgRow> {
    const slug = await freeSlug(name)
    if (!slug) throw new Refusal({ status: 409, code: 'taken', message: 'That name is taken. Pick another.' })
    return orgs.create({ person, slug, name })
  },

  async list(person: string): Promise<OrgRow[]> {
    const me = await db.selectFrom('person').select('email').where('id', '=', person).executeTakeFirstOrThrow()
    const rows = await db.selectFrom('org').select(['id', 'slug', 'name', 'owner_id']).where('deleted_at', 'is', null)
      .where((eb) => eb.or([eb('owner_id', '=', person), eb('id', 'in', eb.selectFrom('member').select('org_id').where('email', '=', me.email.toLowerCase()))]))
      .orderBy('created_at').execute()
    return rows.map((row) => ({ id: row.id, slug: row.slug, name: row.name, owner: row.owner_id === person, address: orgAddress(row.slug) }))
  },

  async owned(person: string): Promise<number> {
    const row = await db.selectFrom('org').select(sql<string>`count(*)`.as('n')).where('owner_id', '=', person).where('deleted_at', 'is', null).executeTakeFirstOrThrow()
    return Number(row.n)
  },

  async remove({ person, slug }: { person: string; slug: string }): Promise<void> {
    const org = await db.selectFrom('org').select(['id', 'owner_id', 'key_hash']).where('slug', '=', slug).where('deleted_at', 'is', null).executeTakeFirst()
    if (!org || org.owner_id !== person) throw new Refusal({ status: 404, code: 'not_found', message: 'There’s no such organization.' })
    if (org.key_hash) await sync.org(org.id).catch(() => undefined)
    await machines.pause({ org: org.id, why: 'deleted' })
    if (org.key_hash) await deps.openrouter.remove(org.key_hash)
    await db.updateTable('org').set({ deleted_at: deps.now(), key_hash: null, slug: `${slug}~${Date.now().toString(36)}` }).where('id', '=', org.id).execute()
  },

  async isMember({ org, email }: { org: string; email: string }): Promise<boolean> {
    const lower = email.toLowerCase()
    const row = await db.selectFrom('org').leftJoin('person', 'person.id', 'org.owner_id').leftJoin('member', (join) => join.onRef('member.org_id', '=', 'org.id').on('member.email', '=', lower))
      .select(['person.email as owner', 'member.email as member']).where('org.id', '=', org).executeTakeFirst()
    return Boolean(row && (row.member || row.owner?.toLowerCase() === lower))
  },

  async setMembers({ org, emails, name }: { org: string; emails: string[]; name?: string | null }): Promise<void> {
    const unique = [...new Set(emails.map((email) => email.trim().toLowerCase()).filter(Boolean))]
    await db.transaction().execute(async (tx) => {
      if (name?.trim()) await tx.updateTable('org').set({ name: name.trim().slice(0, 60) }).where('id', '=', org).execute()
      await tx.deleteFrom('member').where('org_id', '=', org).execute()
      if (unique.length) await tx.insertInto('member').values(unique.map((email) => ({ org_id: org, email }))).execute()
    })
  },

  async bySlug(slug: string) {
    if (slugProblem(slug)) return undefined
    return db.selectFrom('org').selectAll().where('slug', '=', slug).where('deleted_at', 'is', null).executeTakeFirst()
  },

  async byAddress(address: string) {
    const prefix = `${config.url}/`
    if (!address.startsWith(prefix)) return undefined
    return orgs.bySlug(address.slice(prefix.length))
  },

  async byToken(token: string) {
    return db.selectFrom('org').selectAll().where('admin_token_hash', '=', sha256(token)).where('deleted_at', 'is', null).executeTakeFirst()
  },
}
