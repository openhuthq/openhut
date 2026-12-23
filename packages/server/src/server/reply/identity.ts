import { randomBytes } from 'node:crypto'
import { sql, type Kysely } from 'kysely'
import * as z from 'zod/mini'
import { db } from '../platform/db.ts'
import type { Database } from '../platform/db-schema.ts'
import { HOME_ORG, orgScope } from '../platform/org-scope.ts'
import { publicAddress } from '../platform/address.ts'
import { sameOrigin } from '../platform/live-service.ts'
import { sameSecret } from '../platform/secrets.ts'
import { defineController, RateLimits, securityAccess } from '../platform/security-access.ts'
import { roster } from '../team/people.ts'
import { cookieOf, who, type Caller } from '../team/identity.ts'

const CODE_MS = 15 * 60_000
const CSRF_COOKIE = 'openhut_link_csrf'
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

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)

export const identityController = defineController(async (app) => {
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_req, body, done) => done(null, Object.fromEntries(new URLSearchParams(String(body)))))

  app.get('/:code', { config: { security: securityAccess.public(RateLimits.chatIdentityLink) }, schema: { params: CodeParams } }, async (req, reply) => {
    const found = codes.get(req.params.code)
    if (!found || Date.now() - found.at > CODE_MS || found.org !== orgScope.current()) return reply.redirect(`${publicAddress()}/?linked=expired`)
    const caller = await who(req).catch(() => undefined)
    if (!caller) return reply.redirect(`${publicAddress()}/login`)
    const nonce = randomBytes(18).toString('base64url')
    const secure = publicAddress().startsWith('https://') ? '; Secure' : ''
    reply.header('set-cookie', `${CSRF_COOKIE}=${nonce}; Path=/; HttpOnly; SameSite=Lax; Max-Age=900${secure}`)
    const action = `${publicAddress()}/api/chat-identities/${encodeURIComponent(req.params.code)}`
    return reply.type('text/html; charset=utf-8').send(
      `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Link ${escapeHtml(found.platform)} account</title>`
      + `<body style="margin:0;display:grid;place-items:center;min-height:90vh;font:15px/1.5 -apple-system,system-ui,sans-serif;color:#0b0b0b;background:#fafaf9">`
      + `<main style="max-width:420px;padding:0 16px;text-align:center"><h1 style="margin:0 0 8px;font-size:20px">Link ${escapeHtml(found.platform)}</h1>`
      + `<p style="margin:0 0 18px;color:#45464a">Confirm linking your ${escapeHtml(found.platform)} account to ${escapeHtml(caller.email)}.</p>`
      + `<form method="post" action="${escapeHtml(action)}"><input type="hidden" name="csrf" value="${escapeHtml(nonce)}">`
      + `<button type="submit" style="padding:10px 18px;border:0;border-radius:8px;background:#0b0b0b;color:#fff;font:inherit;cursor:pointer">Confirm link</button></form></main></body>`,
    )
  })

  app.post('/:code', { config: { security: securityAccess.public(RateLimits.chatIdentityLink) }, schema: { params: CodeParams, body: z.object({ csrf: z.optional(z.string()) }) } }, async (req, reply) => {
    const found = codes.get(req.params.code)
    if (!found || Date.now() - found.at > CODE_MS || found.org !== orgScope.current()) return reply.redirect(`${publicAddress()}/?linked=expired`)
    const caller = await who(req).catch(() => undefined)
    if (!caller) return reply.redirect(`${publicAddress()}/login`)
    const expected = cookieOf({ req, name: CSRF_COOKIE }) ?? ''
    const given = req.body.csrf ?? ''
    if (!sameOrigin(req) || !expected || !sameSecret({ given, expected })) return reply.code(403).send({ error: { type: 'invalid_request_error', message: 'Confirm the link from the confirmation page.' } })
    codes.delete(req.params.code)
    reply.header('set-cookie', `${CSRF_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`)
    await db.insertInto('chat_identity').values({ platform: found.platform, user_id: found.userId, member_id: caller.id })
      .onConflict((conflict) => conflict.columns(['org_id', 'platform', 'user_id']).doUpdateSet({ member_id: caller.id, linked_at: new Date() })).execute()
    return reply.redirect(`${publicAddress()}/?linked=${encodeURIComponent(found.platform)}`)
  })
})

const CodeParams = z.object({ code: z.string().check(z.maxLength(100)) })
