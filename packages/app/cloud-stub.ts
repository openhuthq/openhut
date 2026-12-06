import type { IncomingMessage, ServerResponse } from 'node:http'

type Org = { slug: string; name: string; state: string; made: number; failing: boolean }

const RESERVED = new Set(['api', 'auth', 'new', 'start', 'billing', 'admin', 'www'])
const TAKEN = new Set(['globex', 'openhut'])
const STEPS = ['Organization made', 'Starting your computer', 'Waking Chief of Staff']
const orgs: Org[] = []

function send({ res, status = 200, body }: { res: ServerResponse; status?: number; body?: unknown }) {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(body === undefined ? '' : JSON.stringify(body))
}

function who(req: IncomingMessage): string | undefined {
  return req.headers.cookie?.match(/stub=(\w+)/)?.[1]
}

function slugCheck(raw: string) {
  const slug = raw.toLowerCase()
  if (!/^[a-z0-9][a-z0-9-]{1,39}$/.test(slug)) return { available: false, reason: 'invalid', slug }
  if (RESERVED.has(slug)) return { available: true, slug: `${slug}-org` }
  if (TAKEN.has(slug) || orgs.some((org) => org.slug === slug)) return { available: false, reason: 'taken', slug }
  return { available: true, slug }
}

function status(org: Org) {
  if (org.failing) return { state: 'failed', steps: STEPS.map((label, index) => ({ label, done: index === 0 })), error: 'Its computer didn’t answer in time. Nothing is lost.' }
  const done = Math.floor((Date.now() - org.made) / 3000) + 1
  return { state: done > STEPS.length ? 'ready' : 'starting', steps: STEPS.map((label, index) => ({ label, done: index < done })) }
}

async function bodyOf(req: IncomingMessage): Promise<Record<string, string>> {
  let text = ''
  for await (const chunk of req) text += chunk
  return text ? JSON.parse(text) : {}
}

export async function cloudStub(req: IncomingMessage, res: ServerResponse, next: () => void) {
  const url = new URL(req.url ?? '/', 'http://stub')
  const path = url.pathname
  if (path === '/auth/google') {
    res.writeHead(302, { 'set-cookie': `stub=${url.searchParams.get('as') ?? 'in'}; Path=/`, location: url.searchParams.get('to') ?? '/' })
    return res.end()
  }
  if (path === '/auth/out') {
    res.writeHead(302, { 'set-cookie': 'stub=; Path=/; Max-Age=0', location: '/' })
    return res.end()
  }
  const opened = orgs.find((one) => path.startsWith(`/${one.slug}/`))
  if (opened) {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    return res.end(`<p style="font:15px system-ui;margin:40px">${opened.name}’s app opens here.</p>`)
  }
  if (!path.startsWith('/api/')) return next()
  const person = who(req)
  if (!person) return send({ res, status: 401, body: { error: { code: 'signed_out', message: 'Sign in first.' } } })
  if (path === '/api/me') return send({ res, body: { email: 'mo@acme.com', name: 'Mo', approved: person !== 'waitlist', balance: 12.4, orgs: orgs.map(({ slug, name, state }) => ({ slug, name, state })), suggestion: { name: 'Acme', slug: 'acme' } } })
  if (path.startsWith('/api/slugs/')) return send({ res, body: slugCheck(decodeURIComponent(path.slice('/api/slugs/'.length))) })
  if (path === '/api/billing') return send({ res, body: { balance: 12.4, total: 7.6, byOrg: orgs.map((org, index) => ({ slug: org.slug, name: org.name, usd: 5.2 - index * 2.8 })) } })
  if (path === '/api/orgs' && req.method === 'POST') {
    const { name, slug } = await bodyOf(req)
    const check = slugCheck(slug ?? '')
    if (!check.available) return send({ res, status: 409, body: { error: { code: check.reason, message: 'That address is taken. Pick another name.' } } })
    orgs.push({ slug: check.slug, name, state: 'starting', made: Date.now(), failing: check.slug.startsWith('broken') })
    return send({ res, body: { slug: check.slug } })
  }
  const org = orgs.find((one) => path.startsWith(`/api/orgs/${one.slug}/`))
  if (org && path.endsWith('/status')) return send({ res, body: status(org) })
  if (org && path.endsWith('/wake')) {
    org.failing = false
    org.made = Date.now()
    return send({ res, status: 202 })
  }
  return send({ res, status: 404, body: { error: { code: 'not_found', message: 'Not found.' } } })
}
