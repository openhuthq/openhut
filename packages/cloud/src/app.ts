import { createReadStream, existsSync, statSync } from 'node:fs'
import { extname, join, normalize, sep } from 'node:path'
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify'
import { sql } from 'kysely'
import { authRoutes, personOf } from './auth.ts'
import { config, rules } from './config.ts'
import { db } from './db.ts'
import { deps } from './deps.ts'
import { ledger } from './ledger.ts'
import { machineOf, machines, orgAddress } from './machines.ts'
import { freeSlug, normalSlug, orgs, Refusal, slugCheck, suggestedName, type OrgRow } from './orgs.ts'
import { billingPage, orgsPage, signInPage, waitlistPage } from './pages/cloud.ts'
import { proxyRequest, proxyUpgrade, TYPES } from './proxy.ts'
import { sync } from './sync.ts'

export function orgPath(url: string): { slug: string; rest: string } | null {
  const match = /^\/([^/?#]+)(.*)$/.exec(url)
  if (!match || rules.reserved.includes(match[1]!)) return null
  const rest = match[2]!
  if (rest && !rest.startsWith('/') && !rest.startsWith('?')) return null
  return { slug: match[1]!, rest: rest.startsWith('?') ? `/${rest}` : rest || '/' }
}

async function orgOf(url: string) {
  const path = orgPath(url)
  const org = path ? await orgs.bySlug(path.slug) : undefined
  return org && path ? { org, rest: path.rest } : null
}

async function signedIn(req: FastifyRequest, reply: FastifyReply) {
  const person = await personOf(req.headers.cookie)
  if (!person) void reply.redirect(`/sign-in?to=${encodeURIComponent(req.url)}`)
  return person
}

function sendFile({ reply, root, path }: { reply: FastifyReply; root: string; path: string }) {
  const file = join(root, normalize(`/${path}`))
  if (!file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) return reply.code(404).type('text/plain').send('Not found.')
  return reply.type(TYPES[extname(file)] ?? 'application/octet-stream').header('cache-control', file.endsWith('.html') ? 'no-cache' : 'public, max-age=31536000, immutable').send(createReadStream(file))
}

type Machine = NonNullable<Awaited<ReturnType<typeof machineOf>>>
const publicState = (machine: Machine | undefined) => !machine || machine.wake_error ? 'failed' : machine.state === 'awake' ? 'ready' : machine.state === 'asleep' ? 'asleep' : 'starting'
const usd = (micros: number) => micros / 1_000_000

function started(made: OrgRow): OrgRow {
  void machines.create(made.id)
  return made
}
const refused = (reply: FastifyReply, status: number, code: string, message: string) => reply.code(status).send({ error: { code, message } })

async function installOf(req: FastifyRequest, reply: FastifyReply) {
  const token = (req.headers.authorization ?? '').replace(/^Bearer /, '')
  const org = token ? await orgs.byToken(token) : undefined
  if (!org) void reply.code(401).send({ error: { type: 'invalid_request_error', message: 'That install token isn’t valid.' } })
  return org
}

export async function buildApp() {
  const app = Fastify({ logger: false, bodyLimit: 1 << 20, trustProxy: true })
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_req, body, done) => done(null, Object.fromEntries(new URLSearchParams(body as string))))

  app.addHook('onRequest', async (req, reply) => {
    const url = req.raw.url ?? '/'
    const found = await orgOf(url)
    if (!found) return
    const bare = /^\/[^/?]+(\?.*)?$/.exec(url)
    if (bare && ['GET', 'HEAD'].includes(req.method)) return reply.redirect(`/${found.org.slug}/${bare[1] ?? ''}`, 308)
    reply.hijack()
    await proxyRequest({ req: req.raw, res: reply.raw, ...found })
  })

  app.addHook('onRequest', async (req, reply) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || req.url.startsWith('/api/installs/') || req.url.startsWith('/oauth/token')) return
    if (req.headers.origin === new URL(config.url).origin) return
    return reply.code(403).type('text/plain').send('Send this from the OpenHut Cloud page.')
  })

  app.server.on('upgrade', (req, socket, head) => {
    void (async () => {
      const found = await orgOf(req.url ?? '/')
      if (!found) return void socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
      await proxyUpgrade({ req, socket, head, ...found })
    })().catch(() => socket.destroy())
  })

  await app.register(authRoutes)

  app.get('/api/health', async () => {
    await sql`select 1`.execute(db)
    return { object: 'health', ok: true }
  })

  app.get('/oauth/callback', async (req: FastifyRequest<{ Querystring: Record<string, string> }>, reply) => {
    const query = new URLSearchParams(req.query)
    const slug = query.get('state')?.split('.')[0] ?? ''
    if (!slug || !(await orgs.bySlug(slug))) return reply.status(400).type('text/plain').send('This sign-in link is broken. Start it again from OpenHut.')
    return reply.redirect(`/${slug}/api/connection-authorizations/callback?${query}`)
  })

  app.get('/sign-in', async (req: FastifyRequest<{ Querystring: { to?: string; error?: string } }>, reply) =>
    reply.type('text/html').send(signInPage({ to: req.query.to ?? '/', error: Boolean(req.query.error) })))

  const appDir = config.appDir
  const hasApp = existsSync(join(appDir, 'cloud', 'index.html'))
  const screen = (reply: FastifyReply) => sendFile({ reply, root: join(appDir, 'cloud'), path: 'index.html' })
  if (hasApp) {
    app.get('/assets/*', async (req: FastifyRequest<{ Params: { '*': string } }>, reply) => sendFile({ reply, root: join(appDir, 'assets'), path: req.params['*'] }))
    app.get('/cloud/*', async (req: FastifyRequest<{ Params: { '*': string } }>, reply) => sendFile({ reply, root: join(appDir, 'cloud'), path: req.params['*'] }))
  }

  app.get('/', async (req, reply) => {
    if (hasApp) return screen(reply)
    const person = await signedIn(req, reply)
    if (!person) return reply
    const list = await orgs.list(person.id)
    if (!person.approved) return reply.type('text/html').send(waitlistPage({ person, orgs: list }))
    return reply.type('text/html').send(orgsPage({ person, orgs: list, owned: await orgs.owned(person.id), balance: await ledger.balance(person.id) }))
  })

  app.get('/new', async (_req, reply) => hasApp ? screen(reply) : reply.redirect('/'))

  app.post('/orgs', async (req: FastifyRequest<{ Body: { slug?: string; name?: string } }>, reply) => {
    const person = await signedIn(req, reply)
    if (!person) return reply
    const name = String(req.body?.name ?? '')
    const slug = normalSlug(String(req.body?.slug ?? '').trim() || name)
    try {
      const made = started(await orgs.create({ person: person.id, slug, name }))
      return reply.redirect(made.address)
    } catch (error) {
      if (!(error instanceof Refusal)) throw error
      const list = await orgs.list(person.id)
      return reply.code(error.status).type('text/html').send(orgsPage({ person, orgs: list, owned: await orgs.owned(person.id), balance: await ledger.balance(person.id), error: error.message, values: { slug, name } }))
    }
  })

  app.post('/orgs/:slug/delete', async (req: FastifyRequest<{ Params: { slug: string } }>, reply) => {
    const person = await signedIn(req, reply)
    if (!person) return reply
    await orgs.remove({ person: person.id, slug: req.params.slug }).catch((error: unknown) => { if (!(error instanceof Refusal)) throw error })
    return reply.redirect('/')
  })

  app.get('/orgs/:slug/open', async (req: FastifyRequest<{ Params: { slug: string }; Querystring: { export?: string } }>, reply) => {
    const person = await signedIn(req, reply)
    if (!person) return reply
    const org = await db.selectFrom('org').selectAll().where('slug', '=', req.params.slug).where('deleted_at', 'is', null).executeTakeFirst()
    if (!org || !(await orgs.isMember({ org: org.id, email: person.email }))) return reply.code(404).type('text/plain').send('There’s no such organization, or you aren’t in it.')
    const exporting = Boolean(req.query.export) && org.owner_id === person.id
    await machines.wake({ org: org.id, reason: exporting ? 'export' : 'member' })
    return reply.redirect(exporting ? `${orgAddress(org.slug)}/api/export` : orgAddress(org.slug))
  })

  app.get('/billing', async (req, reply) => {
    if (hasApp) return screen(reply)
    const person = await signedIn(req, reply)
    if (!person) return reply
    const last = await db.selectFrom('event').select(sql<Date | null>`max(at)`.as('at')).where('kind', '=', 'sync_ok').executeTakeFirst()
    return reply.type('text/html').send(billingPage({ person, statement: await ledger.statement({ person: person.id, now: deps.now() }), updatedAt: last?.at ? new Date(last.at) : null }))
  })

  app.get('/api/me', async (req, reply) => {
    const person = await personOf(req.headers.cookie)
    if (!person) return reply.code(401).send({ error: { code: 'signed_out', type: 'invalid_request_error', message: 'Sign in to OpenHut Cloud first.' } })
    const list = await orgs.list(person.id)
    const name = suggestedName({ email: person.email, name: person.name })
    return {
      object: 'account', email: person.email, name: person.name, approved: person.approved, balance: usd(await ledger.balance(person.id)),
      orgs: await Promise.all(list.map(async (org) => ({ slug: org.slug, name: org.name, state: publicState(await machineOf(org.id)) }))),
      suggestion: { name, slug: await freeSlug(name) },
      owned: await orgs.owned(person.id), ownLimit: person.approved ? rules.maxOwnedOrgs : 0,
      organizations: list.map((org) => ({ id: org.id, name: org.name, url: org.address, website: null })),
    }
  })

  app.get('/api/slugs/:slug', async (req: FastifyRequest<{ Params: { slug: string } }>) => slugCheck(req.params.slug))

  app.post('/api/orgs', async (req: FastifyRequest<{ Body: { name?: unknown; slug?: unknown } }>, reply) => {
    const person = await personOf(req.headers.cookie)
    if (!person) return refused(reply, 401, 'signed_out', 'Sign in to OpenHut Cloud first.')
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : ''
    if (!name) return refused(reply, 400, 'name', 'Give the organization a name.')
    const slug = normalSlug(typeof req.body?.slug === 'string' && req.body.slug.trim() ? req.body.slug : name)
    try {
      return reply.code(201).send({ slug: started(await orgs.create({ person: person.id, slug, name })).slug })
    } catch (error) {
      if (!(error instanceof Refusal)) throw error
      return refused(reply, error.status, error.code, error.message)
    }
  })

  app.get('/api/billing', async (req, reply) => {
    const person = await personOf(req.headers.cookie)
    if (!person) return refused(reply, 401, 'signed_out', 'Sign in to OpenHut Cloud first.')
    const statement = await ledger.statement({ person: person.id, now: deps.now() })
    const byOrg = statement.orgs.map((org) => ({ slug: org.slug, name: org.name, usd: usd(org.ai + org.computer) }))
    return { balance: usd(statement.balance), total: byOrg.reduce((sum, org) => sum + org.usd, 0), byOrg }
  })

  app.post('/api/organizations', async (req: FastifyRequest<{ Body: { name?: unknown } }>, reply) => {
    const person = await personOf(req.headers.cookie)
    if (!person) return reply.code(401).send({ error: { type: 'invalid_request_error', message: 'Sign in to OpenHut Cloud first.' } })
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : ''
    if (!name) return reply.code(400).send({ error: { type: 'invalid_request_error', message: 'Give the organization a name.', param: 'name' } })
    try {
      const made = started(await orgs.createNamed({ person: person.id, name }))
      return reply.code(201).send({ object: 'organization', id: made.id, name: made.name, url: made.address })
    } catch (error) {
      if (!(error instanceof Refusal)) throw error
      return reply.code(error.status).send({ error: { type: 'invalid_request_error', message: error.message } })
    }
  })

  app.put('/api/installs/members', async (req: FastifyRequest<{ Body: { name?: unknown; members?: unknown } }>, reply) => {
    const org = await installOf(req, reply)
    if (!org) return reply
    const members = Array.isArray(req.body?.members) ? req.body.members : null
    if (!members) return reply.code(400).send({ error: { type: 'invalid_request_error', message: 'Send members as a list.', param: 'members' } })
    const emails = members.map((member) => (member as { email?: unknown })?.email).filter((email): email is string => typeof email === 'string')
    await orgs.setMembers({ org: org.id, emails, name: typeof req.body?.name === 'string' ? req.body.name : null })
    return { object: 'members', count: emails.length }
  })

  app.post('/api/installs/turns', async (req: FastifyRequest<{ Body: { agent?: { id?: string; name?: string }; usd?: number } }>, reply) => {
    const org = await installOf(req, reply)
    if (!org) return reply
    const agent = req.body?.agent?.id ? { id: String(req.body.agent.id), name: String(req.body.agent.name ?? req.body.agent.id) } : undefined
    const usd = typeof req.body?.usd === 'number' && Number.isFinite(req.body.usd) && req.body.usd >= 0 ? req.body.usd : 0
    void sync.turnEnded({ org: org.id, agent, usd }).catch((error: unknown) => console.error('turn sync failed', error))
    return reply.code(202).send({ object: 'turn', accepted: true })
  })

  app.post('/api/installs/refused', async (req, reply) => {
    const org = await installOf(req, reply)
    if (!org) return reply
    const { retry, balance } = await sync.refused(org.id)
    return { object: 'credits', retry, balance: balance / 1_000_000 }
  })

  return app
}
