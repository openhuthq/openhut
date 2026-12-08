import { randomBytes } from 'node:crypto'
import { sql, type Kysely } from 'kysely'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import * as z from 'zod/mini'
import { db } from '../platform/db.ts'
import type { Database } from '../platform/db-schema.ts'
import { HOME_ORG, orgScope } from '../platform/org-scope.ts'
import { publicAddress } from '../platform/address.ts'
import { roster } from '../team/people.ts'
import { who, type Caller } from '../team/identity.ts'

const CODE_MS = 15 * 60_000
const codes = new Map<string, { org: string; platform: string; userId: string; at: number }>()

export type ChannelUser = { platform: string; id: string; email?: string }

export const identity = {
  async memberOf(user: ChannelUser): Promise<Caller | undefined> {
    const linked = await db.selectFrom('chat_identity').select('member_id').where('platform', '=', user.platform).where('user_id', '=', user.id).executeTakeFirst()
    const people = db.selectFrom(roster()).select(['id', 'email', 'role']).where('removed_at', 'is', null)
    if (linked) return people.where('id', '=', linked.member_id).executeTakeFirst()
    return user.email ? people.where('email', '=', user.email.toLowerCase()).executeTakeFirst() : undefined
  },

  linkUrl(user: ChannelUser): string {
    const now = Date.now()
    for (const [code, each] of codes) if (now - each.at > CODE_MS) codes.delete(code)
    const code = randomBytes(18).toString('base64url')
    codes.set(code, { org: orgScope.current(), platform: user.platform, userId: user.id, at: now })
    return `${publicAddress()}/api/chat-identities/${code}`
  },
}

export async function createIdentityTable(database: Kysely<Database>): Promise<void> {
  await sql`create table if not exists chat_identity (
    org_id text not null default ${sql.lit(HOME_ORG)}, platform text not null, user_id text not null, member_id text not null,
    linked_at timestamptz not null default now(), primary key (org_id, platform, user_id))`.execute(database)
}

export const identityController: FastifyPluginAsyncZod = async (app) => {
  app.get('/:code', { schema: { params: z.object({ code: z.string() }) } }, async (req, reply) => {
    const found = codes.get(req.params.code)
    if (!found || Date.now() - found.at > CODE_MS || found.org !== orgScope.current()) return reply.redirect(`${publicAddress()}/?linked=expired`)
    const caller = await who(req).catch(() => undefined)
    if (!caller) return reply.redirect(`${publicAddress()}/login`)
    codes.delete(req.params.code)
    await db.insertInto('chat_identity').values({ platform: found.platform, user_id: found.userId, member_id: caller.id })
      .onConflict((conflict) => conflict.columns(['org_id', 'platform', 'user_id']).doUpdateSet({ member_id: caller.id, linked_at: new Date() })).execute()
    return reply.redirect(`${publicAddress()}/?linked=${encodeURIComponent(found.platform)}`)
  })
}
