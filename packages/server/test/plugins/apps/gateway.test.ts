import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { Miniflare, convertV4MiniflareOptions, Response } from 'miniflare'

test('workerd enforces Access identity, audience, host, origin and per-viewer D1 storage', async (t) => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const keys = [{ ...publicKey.export({ format: 'jwk' }), kid: 'test' }]
  const issuer = 'https://acme.cloudflareaccess.com'
  const host = 'expenses.internal.example.com'
  const origin = 'https://' + host
  const settings = { issuer, host, aud: 'app', html: '<h1>Private</h1>', release: 'v1', viewers: ['a@example.com', 'b@example.com'] }
  const gateway = readFileSync(new URL('../../../src/plugins/apps/gateway.js', import.meta.url), 'utf8')
  const mf = new Miniflare(
    convertV4MiniflareOptions({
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
  t.after(() => mf.dispose())
  const db = await mf.getD1Database('DB')
  await db.exec('CREATE TABLE state (owner TEXT PRIMARY KEY, value TEXT NOT NULL)')
  await db.exec('CREATE TABLE grants (release TEXT PRIMARY KEY, viewers TEXT NOT NULL, expires INTEGER NOT NULL)')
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
  const allowed = await mf.dispatchFetch(origin, { headers: a })
  assert.equal(allowed.status, 200)
  assert.equal(await allowed.text(), settings.html)
  const url = origin + '/api/state'
  const write = (source: string) =>
    mf.dispatchFetch(url, { method: 'PUT', headers: { ...a, Origin: source, 'Content-Type': 'application/json' }, body: '{"expenses":2}' })
  assert.equal((await write('https://other.example.com')).status, 403)
  assert.equal((await write(origin)).status, 204)
  assert.deepEqual(await (await mf.dispatchFetch(url, { headers: a })).json(), { expenses: 2 })
  assert.equal(await (await mf.dispatchFetch(url, { headers: headers(jwt({ email: 'b@example.com' })) })).json(), null)
  await db.exec('UPDATE grants SET expires = unixepoch() - 1')
  assert.equal((await mf.dispatchFetch(origin, { headers: a })).status, 403)
  t.diagnostic('Valid viewer → 200. Wrong host, invalid token, wrong audience, expired, unlisted or cross-origin → 403. D1 isolated per viewer.')
})
