import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { Miniflare, convertV4MiniflareOptions, Response } from 'miniflare'

test('workerd enforces Access identity, audience, host, origin, private storage and the shared copy', async (t) => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const keys = [{ ...publicKey.export({ format: 'jwk' }), kid: 'test' }]
  const issuer = 'https://acme.cloudflareaccess.com'
  const host = 'expenses.internal.example.com'
  const origin = 'https://' + host
  const alias = 'https://old.internal.example.com'
  const settings = { issuer, host, aliases: [{ host: new URL(alias).host, aud: 'old' }], aud: 'app', html: '<h1>Private</h1>', release: 'v1', viewers: ['a@example.com', 'b@example.com'] }
  const source = (name: string) => readFileSync(new URL('../../../src/plugins/apps/' + name, import.meta.url), 'utf8')
  const gateway = source('gateway.js')
  const worker = (more: object = {}) => new Miniflare(
    convertV4MiniflareOptions({
      ...more,
      modules: true,
      script: 'const SETTINGS = ' + JSON.stringify(settings) + '\n' + gateway,
      compatibilityDate: '2026-06-01',
      d1Databases: ['DB'],
      outboundService: async (req) => {
        assert.equal(req.url, issuer + '/cdn-cgi/access/certs')
        return Response.json({ keys })
      },
    }),
  )
  const mf = worker()
  t.after(() => mf.dispose())
  const db = await mf.getD1Database('DB')
  const tables = source('cloudflare.ts').match(/CREATE TABLE IF NOT EXISTS [^']+/g)!
  for (const table of tables) if (!table.includes(' shared ')) await db.exec(table)
  await db.prepare('INSERT INTO grants VALUES (?, ?, unixepoch() + 900)').bind('v1', JSON.stringify(settings.viewers)).run()
  const enc = (data: object) => Buffer.from(JSON.stringify(data)).toString('base64url')
  function jwt(overrides: object = {}) {
    const input =
      enc({ kid: 'test', alg: 'RS256' }) +
      '.' +
      enc({ aud: ['app'], iss: issuer, type: 'app', email: 'a@example.com', exp: Math.floor(Date.now() / 1000) + 60, ...overrides })
    return input + '.' + sign('sha256', Buffer.from(input), privateKey).toString('base64url')
  }
  const headers = (token: string) => ({ 'Cf-Access-Jwt-Assertion': token })
  for (const token of [
    '',
    'invalid',
    jwt() + 'x',
    jwt({ exp: 1 }),
    jwt({ aud: ['another'] }),
    jwt({ iss: 'other' }),
    jwt({ email: 'unlisted@example.com' }),
  ]) {
    assert.equal((await mf.dispatchFetch(origin, { headers: headers(token) })).status, 403)
  }
  const a = headers(jwt())
  assert.equal((await mf.dispatchFetch('https://other.workers.dev/', { headers: a })).status, 403)
  const old = headers(jwt({ aud: ['old'] }))
  assert.equal((await mf.dispatchFetch(alias, { headers: old })).status, 200)
  assert.equal((await mf.dispatchFetch(alias, { headers: a })).status, 403)
  assert.equal((await mf.dispatchFetch(origin, { headers: old })).status, 403)
  assert.equal((await mf.dispatchFetch(alias)).status, 403)
  const allowed = await mf.dispatchFetch(origin, { headers: a })
  assert.equal(allowed.status, 200)
  assert.equal(await allowed.text(), settings.html)
  const site = worker({ d1Databases: { DB: 'site' }, serviceBindings: { ASSETS: (req: Request) => new Response('file ' + new URL(req.url).pathname, { headers: { 'Content-Type': 'text/javascript', 'Cache-Control': 'public, max-age=60' } }) } })
  t.after(() => site.dispose())
  const grants = await site.getD1Database('DB')
  for (const table of tables) await grants.exec(table)
  await grants.prepare('INSERT INTO grants VALUES (?, ?, unixepoch() + 900)').bind('v1', JSON.stringify(settings.viewers)).run()
  const get = (path: string, who = {}) => site.dispatchFetch(origin + path, { headers: who })
  assert.equal((await get('/assets/app.js')).status, 403, 'a built site’s files stay behind the sign-in too')
  const file = await get('/assets/app.js', a)
  assert.deepEqual([await file.text(), file.headers.get('content-type'), file.headers.get('cache-control')], ['file /assets/app.js', 'text/javascript', 'private, no-cache'])
  assert.match(file.headers.get('content-security-policy')!, /default-src 'self'/)
  assert.equal(await (await get('/api/state', a)).json(), null, 'saving still goes to the Worker')
  const url = origin + '/api/state'
  const write = (source: string) =>
    mf.dispatchFetch(url, { method: 'PUT', headers: { ...a, Origin: source, 'Content-Type': 'application/json' }, body: '{"expenses":2}' })
  assert.equal((await write('https://other.example.com')).status, 403)
  assert.equal((await write(origin)).status, 204)
  assert.deepEqual(await (await mf.dispatchFetch(url, { headers: a })).json(), { expenses: 2 })
  const b = headers(jwt({ email: 'b@example.com' }))
  assert.equal(await (await mf.dispatchFetch(url, { headers: b })).json(), null)

  for (const table of tables) await db.exec(table)
  const everyone = origin + '/api/shared'
  type Sent = { who: object; body: string; tag?: string; from?: string; type?: string }
  const share = ({ who, body, tag, from = origin, type = 'application/json' }: Sent) =>
    mf.dispatchFetch(everyone, { method: 'PUT', headers: { ...who, Origin: from, 'Content-Type': type, ...(tag && { 'If-Match': tag }) }, body })
  const read = async (who: object) => {
    const res = await mf.dispatchFetch(everyone, { headers: { ...who } })
    return { status: res.status, tag: res.headers.get('ETag'), value: res.ok ? await res.json() : undefined }
  }
  assert.equal((await mf.dispatchFetch(everyone)).status, 403)
  assert.deepEqual(await read(a), { status: 200, tag: '"0"', value: null })
  assert.equal((await share({ who: a, body: '{}', tag: '"0"', from: 'https://other.example.com' })).status, 403)
  assert.equal((await share({ who: a, body: '{}', tag: '"0"', type: 'text/plain' })).status, 403)
  assert.equal((await share({ who: a, body: '{', tag: '"0"' })).status, 400)
  assert.equal((await share({ who: a, body: JSON.stringify('x'.repeat(65536)), tag: '"0"' })).status, 413)
  for (const tag of [undefined, '*', '0']) assert.equal((await share({ who: a, body: '{}', tag })).status, 428)
  assert.equal((await share({ who: a, body: '{}', tag: '"7"' })).status, 412)
  assert.deepEqual(await read(a), { status: 200, tag: '"0"', value: null })

  for (const round of [0, 1]) {
    const saves = await Promise.all(
      Array.from({ length: 20 }, (_, n) => share({ who: n % 2 ? a : b, body: JSON.stringify({ round, n }), tag: `"${round}"` })),
    )
    assert.deepEqual(saves.map((res) => res.status).sort(), [204, ...Array(19).fill(412)])
    const won = { round, n: saves.findIndex((res) => res.status === 204) }
    for (const res of saves) {
      assert.equal(res.headers.get('ETag'), `"${round + 1}"`)
      assert.ok(![...res.headers].join().includes('@'))
      if (res.status === 412) assert.deepEqual(await res.json(), won)
    }
    assert.deepEqual(await read(a), { status: 200, tag: `"${round + 1}"`, value: won })
  }
  assert.equal((await share({ who: a, body: '{}', tag: 'W/"2"' })).status, 204, 'Cloudflare weakens the tag when it compresses')
  assert.deepEqual(await (await mf.dispatchFetch(url, { headers: a })).json(), { expenses: 2 }, 'private storage stays apart')
  assert.equal(await (await mf.dispatchFetch(url, { headers: b })).json(), null)

  const code = source('GUIDE.md').match(/```js\n([^`]+)```/)![1]!
  type Page = { change: (key: string, value: unknown) => void; load: () => void; settled: () => Promise<void> }
  type Shown = { state?: Record<string, unknown>; said: string; offline: boolean; lost: boolean | 'then offline' }
  const open = ({ who, path = everyone, sandboxed = false }: { who: object; path?: string; sandboxed?: boolean }) => {
    const shown: Shown = { said: '', offline: false, lost: false }
    const send = async (_: string, options: { method?: string; headers?: object; body?: string }) => {
      if (shown.offline || sandboxed) throw new TypeError('Failed to fetch')
      const res = await mf.dispatchFetch(path, { method: options.method ?? 'GET', headers: { ...who, Origin: origin, ...options.headers }, body: options.body })
      if (shown.lost && options.method) {
        shown.offline = shown.lost === 'then offline'
        throw new TypeError('Failed to fetch')
      }
      return res
    }
    const page: Page = new Function('origin', 'fetch', 'render', 'say', 'addEventListener', 'document', code + '\nreturn { change, load, settled: () => turn }')(
      sandboxed ? 'null' : origin,
      send,
      (state: Shown['state']) => (shown.state = state),
      (text: string) => (shown.said = text),
      () => {},
      { querySelector: () => null },
    )
    return { ...page, shown }
  }
  const [one, two] = [open({ who: a }), open({ who: b })]
  await Promise.all([one.settled(), two.settled()])
  one.change('first', 'refund')
  two.change('second', 'leave')
  assert.deepEqual(two.shown.state, { second: 'leave' }, 'a change shows at once')
  await Promise.all([one.settled(), two.settled()])
  assert.deepEqual((await read(a)).value, { first: 'refund', second: 'leave' }, 'both changes are kept')
  one.load()
  await one.settled()
  two.load()
  await two.settled()
  assert.deepEqual([one.shown, two.shown].map((page) => page.state), Array(2).fill({ first: 'refund', second: 'leave' }))
  one.change('third', 'refund')
  await one.settled()
  two.change('third', 'leave')
  await two.settled()
  assert.match(two.shown.said, /already changed/)
  assert.deepEqual(two.shown.state, { first: 'refund', second: 'leave', third: 'refund' }, 'their change to the same row stays')
  two.change('second', 'refund')
  await two.settled()
  assert.equal(two.shown.said, '', 'the next save clears it')
  two.change('second', 'leave')
  await two.settled()
  two.shown.offline = true
  two.change('fourth', 'leave')
  await two.settled()
  assert.match(two.shown.said, /may not have saved/)
  assert.deepEqual(two.shown.state, { first: 'refund', second: 'leave', third: 'refund' })
  two.shown.offline = false
  two.change('second', 'refund')
  await two.settled()
  assert.match(two.shown.said, /may not have saved/, 'another change does not hide it')
  two.change('fourth', 'leave')
  await two.settled()
  assert.equal(two.shown.said, '')
  two.shown.lost = true
  two.change('fourth', null)
  await two.settled()
  assert.deepEqual([two.shown.said, Object(two.shown.state).fourth], ['', null], 'it was saved, only the answer got lost')
  two.shown.lost = false
  two.shown.offline = true
  two.change('fifth', 'leave')
  await two.settled()
  one.change('fifth', 'leave')
  await one.settled()
  two.shown.offline = false
  two.change('fifth', 'leave')
  await two.settled()
  assert.equal(two.shown.said, '', 'the row is saved now, whoever saved it')
  two.shown.lost = 'then offline'
  two.change('sixth', 'refund')
  two.change('sixth', null)
  await two.settled()
  assert.match(two.shown.said, /may not have saved/, 'an undo is not lost in silence')
  two.shown.lost = two.shown.offline = false
  two.change('sixth', null)
  await two.settled()
  assert.equal(Object(two.shown.state).sixth, 'refund', 'they see what the team has')
  two.change('sixth', null)
  await two.settled()
  assert.deepEqual([two.shown.said, Object((await read(a)).value).sixth], ['', null])
  two.change('big', 'x'.repeat(65536))
  await two.settled()
  assert.match(two.shown.said, /app is full/)

  const team = Array.from({ length: 8 }, () => open({ who: a }))
  await Promise.all(team.map((page) => page.settled()))
  team.forEach((page, n) => page.change('row' + n, { text: 'Call', done: false }))
  await Promise.all(team.map((page) => page.settled()))
  team.forEach((page, n) => {
    const row = page.shown.state!['row' + n] as { done: boolean }
    row.done = true
    page.change('row' + n, row)
  })
  await Promise.all(team.map((page) => page.settled()))
  const rows = (await read(a)).value as Record<string, unknown>
  assert.deepEqual(team.map((page, n) => [rows['row' + n], page.shown.said]), Array(8).fill([{ text: 'Call', done: true }, '']))
  const draft = open({ who: a, sandboxed: true })
  await draft.settled()
  draft.change('first', 'leave')
  await draft.settled()
  assert.deepEqual([draft.shown.state, draft.shown.said], [{ first: 'leave' }, ''])
  const [laptop, phone] = [open({ who: b, path: url }), open({ who: b, path: url })]
  await Promise.all([laptop.settled(), phone.settled()])
  phone.change('milk', true)
  await phone.settled()
  laptop.change('eggs', true)
  await laptop.settled()
  assert.deepEqual(await (await mf.dispatchFetch(url, { headers: b })).json(), { milk: true, eggs: true }, 'the same code saves privately at /api/state')

  await db.prepare('UPDATE grants SET viewers = ?').bind(JSON.stringify(['a@example.com'])).run()
  const last = await read(a)
  assert.equal((await read(b)).status, 403)
  assert.equal((await share({ who: b, body: '{}', tag: last.tag! })).status, 403)
  assert.deepEqual(await read(a), last)
  const gone = open({ who: b })
  await gone.settled()
  assert.match(gone.shown.said, /Couldn’t load/)
  assert.equal(gone.shown.state, undefined, 'a failed load is not an empty app')
  gone.change('first', 'leave')
  assert.match(gone.shown.said, /hasn’t loaded/)
  await db.exec('UPDATE grants SET expires = unixepoch() - 1')
  assert.equal((await mf.dispatchFetch(origin, { headers: a })).status, 403)
  t.diagnostic('Valid viewer → 200. Wrong host, invalid token, wrong audience, expired, unlisted or cross-origin → 403. Private state per viewer, one shared copy, one winner per save.')
})

test('server code is reached only through the sign-in, and never sees what proves it', async (t) => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const issuer = 'https://acme.cloudflareaccess.com'
  const host = 'posts.internal.example.com'
  const origin = 'https://' + host
  const settings = { issuer, host, aud: 'app', bot: 'bot.access', html: '', release: 'v1', viewers: ['a@example.com'] }
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: true,
    compatibilityDate: '2026-06-01',
    d1Databases: ['DB'],
    durableObjects: { APP: 'App' },
    script: `import { DurableObject } from 'cloudflare:workers'
      const SETTINGS = ${JSON.stringify(settings)}
      ${readFileSync(new URL('../../../src/plugins/apps/gateway.js', import.meta.url), 'utf8')}
      export class App extends DurableObject {
        async fetch(request) {
          const { pathname, search } = new URL(request.url)
          if (pathname === '/crash') throw new Error('private detail')
          return Response.json({ path: pathname + search, method: request.method, body: await request.text(), headers: Object.fromEntries(request.headers) }, { headers: { 'Set-Cookie': 'a=b', 'Content-Security-Policy': 'default-src *' } })
        }
      }`,
    outboundService: async () => Response.json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'test' }] }),
  }))
  t.after(() => mf.dispose())
  const db = await mf.getD1Database('DB')
  await db.exec('CREATE TABLE grants (release TEXT PRIMARY KEY, viewers TEXT NOT NULL, expires INTEGER NOT NULL)')
  await db.prepare('INSERT INTO grants VALUES (?, ?, unixepoch() + 900)').bind('v1', '["a@example.com"]').run()
  const enc = (data: object) => Buffer.from(JSON.stringify(data)).toString('base64url')
  const as = (who: object) => {
    const input = enc({ kid: 'test', alg: 'RS256' }) + '.' + enc({ aud: ['app'], iss: issuer, type: 'app', exp: Math.floor(Date.now() / 1000) + 60, ...who })
    return { 'Cf-Access-Jwt-Assertion': input + '.' + sign('sha256', Buffer.from(input), privateKey).toString('base64url') }
  }
  const call = (path: string, headers: object = {}, method = 'GET') => mf.dispatchFetch(origin + path, { method, headers: { ...headers }, ...(method !== 'GET' && { body: '{}' }) })
  const person = as({ email: 'a@example.com' })
  const bot = as({ aud: 'app', common_name: 'bot.access' })

  assert.equal((await call('/api/app/posts')).status, 403)
  assert.equal((await call('/api/app/posts', as({ email: 'other@example.com' }))).status, 403)
  for (const who of [{ aud: 'app', common_name: 'another.access' }, { aud: 'application', common_name: 'bot.access' }]) assert.equal((await call('/api/app/posts', as(who))).status, 403)
  const said = await call('/api/app/posts?month=1', { ...person, Cookie: 'CF_Authorization=secret', Authorization: 'secret', 'X-OpenHut-Viewer': 'bot', 'CF-Access-Client-Secret': 'secret' })
  const seen = await said.json() as { path: string; headers: Record<string, string> }
  assert.equal(seen.path, '/posts?month=1')
  assert.equal(seen.headers['x-openhut-viewer'], 'a@example.com', 'nobody can pretend to be someone else')
  assert.doesNotMatch(JSON.stringify(seen), /secret|jwt/)
  assert.deepEqual([said.headers.get('set-cookie'), said.headers.get('x-openhut-app')], [null, '1'])
  assert.match(said.headers.get('content-security-policy')!, /default-src 'none'/)
  const outside = await call('/api/app//other.example.com/x', person)
  assert.equal(outside.status, 200)

  assert.equal((await call('/api/app/posts', person, 'POST')).status, 403, 'another site can’t send a change')
  assert.equal((await call('/api/app/posts', { ...person, Origin: 'https://other.example.com' }, 'POST')).status, 403)
  assert.equal((await call('/api/app/posts', { ...person, Origin: origin }, 'POST')).status, 200)
  const byBot = await (await call('/api/app/posts', bot, 'POST')).json() as { body: string; headers: Record<string, string> }
  assert.deepEqual([byBot.body, byBot.headers['x-openhut-viewer']], ['{}', 'bot'])
  for (const path of ['/', '/api/shared', '/api/state', '/api/application']) assert.equal((await call(path, bot)).status, 403, 'a bot reaches only the server code')
  const crash = await call('/api/app/crash', person)
  assert.deepEqual([crash.status, await crash.text()], [500, 'The app hit an error.'])

  await db.exec('UPDATE grants SET expires = 0')
  assert.equal((await call('/api/app/posts', bot)).status, 403, 'a bot’s access ends with everyone’s')
})

test('the example server code sends each item once and on time', async (t) => {
  const code = readFileSync(new URL('../../../src/plugins/apps/SERVER.md', import.meta.url), 'utf8').match(/```js\n([^`]+)```/)![1]!
  const sent: string[] = []
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: true,
    compatibilityDate: '2026-06-01',
    durableObjects: { APP: { className: 'App', useSQLite: true } },
    bindings: { EXAMPLE_KEY: 'k' },
    script: code + `\nexport default { fetch: (request, env) => env.APP.getByName('app').fetch(request) }`,
    outboundService: async (request) => {
      assert.equal(request.headers.get('authorization'), 'Bearer k')
      const text = await request.text()
      sent.push(text)
      return new Response(null, { status: text === 'refused' ? 400 : 200 })
    },
  }))
  t.after(() => mf.dispose())
  const add = (body: object) => mf.dispatchFetch('http://app/items', { method: 'POST', body: JSON.stringify(body) })
  const items = async () => Object.fromEntries((await (await mf.dispatchFetch('http://app/items')).json() as { text: string; status: string }[]).map((item) => [item.text, item.status]))
  assert.equal((await add({ text: 'no time' })).status, 400)
  const now = Date.now()
  for (const [text, at] of [['one', now], ['two', now + 1], ['refused', now + 2], ['later', now + 3600_000]] as const) assert.equal((await add({ text, at })).status, 200)
  for (let tries = 0; tries < 50 && (await items()).refused === 'waiting'; tries++) await new Promise((done) => setTimeout(done, 100))
  await new Promise((done) => setTimeout(done, 300))
  assert.deepEqual(await items(), { one: 'sent', two: 'sent', refused: 'failed', later: 'waiting' })
  assert.deepEqual(sent, ['one', 'two', 'refused'])
})
