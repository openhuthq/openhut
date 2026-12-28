// This trusted module is the only code with a public address. App HTML is data, and an app's own server code is reached only from here.
const BOT = 'bot'
const decode = (part) => Uint8Array.from(atob(part.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0))
const parse = (part) => JSON.parse(new TextDecoder().decode(decode(part)))
let keys,
  expires = 0

async function viewer(request, app) {
  const assertion = request.headers.get('Cf-Access-Jwt-Assertion')
  if (!assertion) return
  const parts = assertion.split('.')
  if (parts.length !== 3) return
  const [head, body, signature] = parts
  const header = parse(head)
  if (header.alg !== 'RS256' || !header.kid || header.crit) return
  if (Date.now() >= expires) {
    const response = await fetch(app.issuer + '/cdn-cgi/access/certs', { redirect: 'manual' })
    if (!response.ok) return
    keys = (await response.json()).keys
    expires = Date.now() + 300000
  }
  const jwk = keys.find((k) => k.kid === header.kid && k.kty === 'RSA')
  if (!jwk) return
  const alg = 'RSASSA-PKCS1-v1_5'
  const key = await crypto.subtle.importKey('jwk', jwk, { name: alg, hash: 'SHA-256' }, false, ['verify'])
  if (!(await crypto.subtle.verify(alg, key, decode(signature), new TextEncoder().encode(head + '.' + body)))) return
  const claims = parse(body)
  const now = Date.now() / 1000
  if (claims.iss !== app.issuer || !Array.isArray(claims.aud) || !claims.aud.includes(app.aud)) return
  if (!Number.isFinite(claims.exp) || claims.exp <= now || claims.nbf > now || claims.type !== 'app') return
  if (app.bot && claims.common_name === app.bot) return BOT
  const email = claims.email?.toLowerCase()
  if (app.viewers.includes(email)) return email
}

const headers = {
  'Cache-Control': 'private, no-store',
  'Content-Security-Policy':
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
}
const site =
  "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
const deny = () => new Response('Access denied', { status: 403, headers })
const tagged = (version) => ({ ...headers, 'Cache-Control': 'private, no-store, no-transform', ETag: '"' + version + '"' })

async function shared(db, status) {
  const row = await db.prepare('SELECT value, version FROM shared').first()
  return new Response(row?.value ?? 'null', { status, headers: { ...tagged(row?.version ?? 0), 'Content-Type': 'application/json' } })
}

async function ask(server, request, url, viewer) {
  const from = new Headers(request.headers)
  for (const name of [...from.keys()]) if (/^(cf-|x-|cookie$|authorization$)/.test(name)) from.delete(name)
  from.set('X-OpenHut-Viewer', viewer)
  const to = new URL(url)
  to.pathname = url.pathname.slice('/api/app'.length)
  const said = await server
    .fetch(new Request(to, { method: request.method, headers: from, body: request.body, redirect: 'manual' }))
    .catch(() => new Response('The app hit an error.', { status: 500 }))
  const answer = new Response(said.body, said)
  answer.headers.delete('Set-Cookie')
  for (const [name, value] of Object.entries({ ...headers, 'X-OpenHut-App': '1' })) answer.headers.set(name, value)
  return answer
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    const address = [SETTINGS, ...(SETTINGS.aliases ?? [])].find((link) => url.origin === 'https://' + link.host)
    if (!address) return deny()
    const app = { ...SETTINGS, aud: address.aud }
    const email = await viewer(request, app).catch(() => undefined)
    if (!email) return deny()
    const grant = await env.DB.prepare('SELECT viewers FROM grants WHERE release = ? AND expires > unixepoch()').bind(app.release).first()
    if (!grant || (email !== BOT && !JSON.parse(grant.viewers).includes(email))) return deny()
    if (env.APP && /^\/api\/app(\/|$)/.test(url.pathname)) {
      if (email !== BOT && !['GET', 'HEAD'].includes(request.method) && request.headers.get('Origin') !== url.origin) return deny()
      return ask(env.APP.getByName('app'), request, url, email)
    }
    if (email === BOT) return deny()
    if (env.ASSETS && !url.pathname.startsWith('/api/') && request.method === 'GET') {
      const file = await env.ASSETS.fetch(request)
      const own = { ...headers, 'Cache-Control': 'private, no-cache', 'Content-Security-Policy': site, 'X-OpenHut-Release': app.release }
      const answer = new Response(file.body, file)
      for (const [name, value] of Object.entries(own)) answer.headers.set(name, value)
      return answer
    }
    if (url.pathname === '/' && request.method === 'GET') {
      return new Response(app.html, { headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8', 'X-OpenHut-Release': app.release } })
    }
    const everyone = url.pathname === '/api/shared'
    if (!everyone && url.pathname !== '/api/state') return new Response(null, { status: 404, headers })
    if (request.method === 'GET') {
      if (everyone) return shared(env.DB, 200)
      const row = await env.DB.prepare('SELECT value FROM state WHERE owner = ?').bind(email).first()
      return new Response(row?.value ?? 'null', { headers: { ...headers, 'Content-Type': 'application/json' } })
    }
    if (request.method !== 'PUT' || request.headers.get('Origin') !== url.origin || request.headers.get('Content-Type') !== 'application/json')
      return deny()
    const size = Number(request.headers.get('Content-Length'))
    if (!(size > 0 && size <= 65536)) return new Response(null, { status: 413, headers })
    let data
    try {
      data = JSON.stringify(await request.json())
    } catch {
      return new Response(null, { status: 400, headers })
    }
    if (everyone) {
      const seen = request.headers.get('If-Match')?.match(/^(?:W\/)?"(\d+)"$/)?.[1]
      if (!seen) return new Response(null, { status: 428, headers })
      const saved = await env.DB.prepare(
        `INSERT INTO shared (id, value, version) SELECT 1, ?1, 1 WHERE ?2 = 0 OR EXISTS (SELECT 1 FROM shared)
        ON CONFLICT(id) DO UPDATE SET value = excluded.value, version = version + 1 WHERE version = ?2 RETURNING version`,
      )
        .bind(data, Number(seen))
        .first()
      return saved ? new Response(null, { status: 204, headers: tagged(saved.version) }) : shared(env.DB, 412)
    }
    await env.DB.prepare('INSERT INTO state (owner, value) VALUES (?, ?) ON CONFLICT(owner) DO UPDATE SET value = excluded.value')
      .bind(email, data)
      .run()
    return new Response(null, { status: 204, headers })
  },
}
