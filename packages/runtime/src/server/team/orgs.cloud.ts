import { randomBytes } from 'node:crypto'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { sql } from 'kysely'
import * as z from 'zod/mini'
import { google } from '../../plugins/connections/google.ts'
import { config } from '../platform/config.ts'
import { db } from '../platform/db.ts'
import { emit, log } from '../platform/events.ts'
import { HttpError, messageOf } from '../platform/http-error.ts'
import { orgScope } from '../platform/org-scope.ts'
import { newId } from '../platform/secrets.ts'
import { credits } from '../../plugins/models/credits.cloud.ts'
import { agentService } from '../agents/agent-service.ts'
import { clearSessionCookie, cookieOf, openSession, sessionAccount, setSessionCookie, who } from './identity.ts'

const MAX_OWNED = 3
const LAST = ['agent', 'member']
const SIGN_IN_MS = 10 * 60_000
const SLUG = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/
const RESERVED = new Set(['api', 'auth', 'oauth', 'login', 'logout', 'sign-in', 'sign-out', 'signin', 'signout', 'signup', 'billing', 'settings', 'organizations', 'orgs',
  'new', 'start', 'admin', 'assets', 'static', 'health', 'status', 'docs', 'help', 'www', 'app', 'internal', 'cloud', 'mail', 'dev', 'account', 'me', 'a', 'inbox'])
const FREE_MAIL = new Set(['gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'live.com', 'yahoo.com', 'icloud.com', 'me.com', 'aol.com', 'proton.me', 'protonmail.com', 'hey.com', 'fastmail.com'])
const STATE = 'oh_cloud_state'
const pending = new Map<string, { verifier: string; to: string; expires: number }>()

type Reason = 'taken' | 'reserved' | 'invalid'
type OrgLine = { id: string; slug: string; name: string; role: string }

export const normalSlug = (text: string): string => text.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '')

export async function slugCheck(text: string): Promise<{ slug: string; available: boolean; reason?: Reason }> {
  const slug = normalSlug(text)
  const reason: Reason | null = !SLUG.test(slug) || slug.includes('--') ? 'invalid' : RESERVED.has(slug) ? 'reserved' : await taken(slug) ? 'taken' : null
  return reason ? { slug, available: false, reason } : { slug, available: true }
}

export function suggestedName({ email, name }: { email: string; name: string }): string {
  const [local = '', domain = ''] = email.split('@')
  if (domain && !FREE_MAIL.has(domain)) return domain.split('.').at(-2)!.replace(/^./, (first) => first.toUpperCase())
  return `${(name.trim().split(/\s+/)[0] || local.split(/[._+-]/)[0] || 'My').replace(/^./, (first) => first.toUpperCase())}’s team`
}

export const approvedEmail = (email: string): boolean => config.approved.some((rule) => rule.startsWith('@') ? email.endsWith(rule) : email === rule)

export const orgs = {
  async me(accountId: string) {
    const account = await db.selectFrom('account').select(['email', 'name', 'approved_at']).where('id', '=', accountId).executeTakeFirstOrThrow()
    const list = await orgs.list(accountId)
    const name = suggestedName({ email: account.email, name: account.name })
    const free = await freeSlug(name)
    return { object: 'account', email: account.email, name: account.name, approved: !!account.approved_at, orgs: list.map(({ slug, name }) => ({ slug, name })), suggestion: { name, slug: free } }
  },

  list: (accountId: string): Promise<OrgLine[]> => orgScope.everywhere(() => db.selectFrom('member').innerJoin('org', 'org.id', 'member.org_id')
    .select(['org.id', 'org.slug', 'org.name', 'member.role']).where('member.account_id', '=', accountId).where('member.removed_at', 'is', null).orderBy('org.created_at').execute()),

  async create({ accountId, name, slug }: { accountId: string; name: string; slug: string }): Promise<{ object: 'org'; id: string; slug: string; name: string }> {
    const account = await db.selectFrom('account').select('approved_at').where('id', '=', accountId).executeTakeFirstOrThrow()
    if (!account.approved_at) throw new HttpError(403, 'You’re on the waitlist. You can make an organization once we let you in.')
    const check = await slugCheck(slug)
    if (!check.available) throw new HttpError(check.reason === 'taken' ? 409 : 400, check.reason === 'invalid' ? 'Use 3 to 40 lowercase letters, numbers and dashes.' : 'That address is taken. Pick another.', { param: 'slug' })
    if ((await orgs.list(accountId)).filter((org) => org.role === 'owner').length >= MAX_OWNED) throw new HttpError(409, `You can own ${MAX_OWNED} organizations. Delete one to make another.`)
    const org = { id: newId('org'), slug: check.slug, name: name.trim().slice(0, 60) || check.slug }
    await db.insertInto('org').values(org).execute()
    orgScope.remember(org)
    await orgScope.run(org.id, async () => {
      await db.insertInto('member').values({ id: newId('usr'), account_id: accountId, role: 'owner' }).execute()
      await credits.open({ slug: org.slug }).catch((err: unknown) => log.warn({ event: 'org.credits_failed', org: org.id, error: messageOf(err) }))
      emit({ name: 'setup.completed', target: { type: 'org', id: org.id } })
    })
    log.info({ event: 'org.created', org: org.id, slug: org.slug })
    return { object: 'org', ...org }
  },

  async rename({ accountId, slug, to }: { accountId: string; slug: string; to: string }): Promise<{ object: 'org'; id: string; slug: string; name: string }> {
    const org = (await orgs.list(accountId)).find((each) => each.slug === slug && each.role === 'owner')
    if (!org) throw new HttpError(404, 'There’s no such organization you own.')
    if (normalSlug(to) === org.slug) return { object: 'org', id: org.id, slug: org.slug, name: org.name }
    const check = await slugCheck(to)
    if (!check.available) throw new HttpError(check.reason === 'taken' ? 409 : 400, check.reason === 'invalid' ? 'Use 3 to 40 lowercase letters, numbers and dashes.' : 'That address is taken. Pick another.', { param: 'slug' })
    await orgScope.everywhere(() => db.updateTable('org').set({ slug: check.slug }).where('id', '=', org.id).execute())
    orgScope.remember({ id: org.id, slug: check.slug })
    log.info({ event: 'org.renamed', org: org.id, from: org.slug, to: check.slug })
    return { object: 'org', id: org.id, slug: check.slug, name: org.name }
  },

  async remove({ accountId, slug }: { accountId: string; slug: string }): Promise<{ id: string; object: 'org'; deleted: true }> {
    const org = (await orgs.list(accountId)).find((each) => each.slug === slug && each.role === 'owner')
    if (!org) throw new HttpError(404, 'There’s no such organization you own.')
    await orgScope.run(org.id, () => agentService.wipe())
    const found = (await sql<{ name: string }>`select table_name as name from information_schema.columns where table_schema = 'public' and column_name = 'org_id'`.execute(db)).rows
    const tables = found.toSorted((a, b) => LAST.indexOf(a.name) - LAST.indexOf(b.name))
    await orgScope.everywhere(async () => {
      for (const { name } of tables) await sql`delete from ${sql.table(name)} where org_id = ${org.id}`.execute(db)
      await db.deleteFrom('org').where('id', '=', org.id).execute()
    })
    orgScope.forget(org.id)
    log.info({ event: 'org.deleted', org: org.id })
    return { id: org.id, object: 'org', deleted: true }
  },


  beginSignIn(to: string): { url: string; state: string } {
    const state = randomBytes(18).toString('base64url')
    const verifier = randomBytes(32).toString('base64url')
    for (const [key, each] of pending) if (each.expires < Date.now()) pending.delete(key)
    pending.set(state, { verifier, to: safeReturn(to), expires: Date.now() + SIGN_IN_MS })
    return { url: google.signInUrl({ redirectUri: callback(), state, verifier }), state }
  },

  async finishSignIn({ state, code, browserState }: { state: string; code: string; browserState: string | undefined }): Promise<{ token: string; to: string }> {
    const started = pending.get(state)
    pending.delete(state)
    if (!started || started.expires < Date.now() || state !== browserState) throw new HttpError(400, 'That Google sign-in expired. Try again.')
    const { email, picture } = await google.verifiedEmail({ code, verifier: started.verifier, redirectUri: callback() })
    if (!email) throw new HttpError(403, 'Google didn’t confirm that email.')
    const found = await db.selectFrom('account').select(['id', 'approved_at']).where('email', '=', email).executeTakeFirst()
    const approvedAt = found?.approved_at ?? (approvedEmail(email) ? new Date() : null)
    const id = found?.id ?? newId('acc')
    if (found) await db.updateTable('account').set({ picture: picture ?? null, approved_at: approvedAt }).where('id', '=', id).execute()
    else await db.insertInto('account').values({ id, email, picture: picture ?? null, approved_at: approvedAt }).execute()
    return { token: await openSession({ accountId: id }), to: started.to }
  },
}

export const cloudController: FastifyPluginAsyncZod = async (app) => {
  app.get('/auth/google', { schema: { querystring: z.object({ to: z.optional(z.string()) }) } }, async (req, reply) => {
    if (!config.googleClientId) throw new HttpError(503, 'Google sign-in isn’t set up on this server yet.')
    const { url, state } = orgs.beginSignIn(req.query.to ?? '/')
    reply.header('set-cookie', stateCookie({ value: state, maxAge: 600 }))
    return reply.redirect(url)
  })

  app.get('/auth/google/callback', { schema: { querystring: z.object({ code: z.optional(z.string()), state: z.optional(z.string()) }) } }, async (req, reply) => {
    reply.header('set-cookie', stateCookie({ value: '', maxAge: 0 }))
    const signed = req.query.code && req.query.state ? await orgs.finishSignIn({ state: req.query.state, code: req.query.code, browserState: cookieOf({ req, name: STATE }) })
      .catch((err: unknown) => { log.warn({ event: 'cloud.sign_in_failed', error: messageOf(err) }); return undefined }) : undefined
    if (!signed) return reply.redirect('/?error=google')
    setSessionCookie({ reply, token: signed.token })
    return reply.redirect(signed.to)
  })

  app.get('/oauth/callback', async (req, reply) => reply.redirect(await oauthHome(req.url)))

  app.post('/sign-out', async (_req, reply) => {
    clearSessionCookie(reply)
    return reply.redirect('/')
  })

  app.get('/api/cloud/me', async (req) => orgs.me(await signedIn(req)))

  app.get('/api/cloud/slugs/:slug', { schema: { params: z.object({ slug: z.string().check(z.maxLength(100)) }) } }, async (req) => slugCheck(req.params.slug))

  app.post('/api/cloud/orgs', { schema: { body: z.object({ name: z.string().check(z.trim(), z.minLength(1), z.maxLength(60)), slug: z.optional(z.string().check(z.maxLength(100))) }) } },
    async (req) => orgs.create({ accountId: await signedIn(req), name: req.body.name, slug: req.body.slug || req.body.name }))

  app.patch('/api/cloud/orgs/:slug', { schema: { params: z.object({ slug: z.string().check(z.maxLength(100)) }), body: z.object({ slug: z.string().check(z.maxLength(100)) }) } },
    async (req) => orgs.rename({ accountId: await signedIn(req), slug: req.params.slug, to: req.body.slug }))

  app.delete('/api/cloud/orgs/:slug', { schema: { params: z.object({ slug: z.string().check(z.maxLength(100)) }) } }, async (req) => orgs.remove({ accountId: await signedIn(req), slug: req.params.slug }))

  app.get('/api/credits', async (req) => { await who(req); return credits.balance() })

  app.post('/api/credits', async (req) => {
    if ((await who(req)).role !== 'owner') throw new HttpError(403, 'Only the owner can turn on credits.')
    await credits.open({ slug: orgScope.slugOf(orgScope.current()) ?? orgScope.current() })
    return credits.balance()
  })
}

async function signedIn(req: Parameters<typeof sessionAccount>[0]): Promise<string> {
  const id = await sessionAccount(req)
  if (!id) throw new HttpError(401, 'Sign in to OpenHut Cloud first.')
  return id
}

const stateCookie = ({ value, maxAge }: { value: string; maxAge: number }): string => `${STATE}=${value}; HttpOnly; SameSite=Lax; Path=/auth/google; Max-Age=${maxAge}${config.cloud?.startsWith('https:') ? '; Secure' : ''}`

const callback = (): string => `${config.cloud}/auth/google/callback`

const safeReturn = (to: string): string => to.startsWith('/') && !to.startsWith('//') && !to.startsWith('/\\') && to.length < 500 ? to : '/'

export async function oauthHome(url: string): Promise<string> {
  const query = url.includes('?') ? url.slice(url.indexOf('?')) : ''
  const orgId = new URLSearchParams(query).get('state')?.split('.')[0]
  const org = orgId ? await db.selectFrom('org').select('slug').where('id', '=', orgId).executeTakeFirst() : undefined
  return org ? `/${org.slug}/api/connection-authorizations/callback${query}` : '/?error=sign-in'
}

const taken = async (slug: string): Promise<boolean> => !!(await db.selectFrom('org').select('id').where('slug', '=', slug).executeTakeFirst())

async function freeSlug(name: string): Promise<string> {
  const base = normalSlug(name).slice(0, 36).replace(/-+$/, '')
  const root = base.length >= 3 ? base : `${base ? `${base}-` : ''}org`
  for (let n = 1; n <= 20; n++) {
    const slug = n === 1 ? root : `${root}-${n}`
    if ((await slugCheck(slug)).available) return slug
  }
  return `${root}-${randomBytes(2).toString('hex')}`
}

