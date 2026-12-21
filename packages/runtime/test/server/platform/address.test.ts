import { test } from 'node:test'
import assert from 'node:assert/strict'
import { caddyfile, checkAddress } from '../../../src/server/platform/address.ts'

test('the proxy serves plain HTTP on :80 before an address is set, then the address with its own certificate, and holds requests while the server restarts', () => {
  assert.match(caddyfile(undefined), /auto_https off[\s\S]*:80 \{\n\tencode zstd gzip\n\treverse_proxy openhut:\d+ \{\n\t\tlb_try_duration 180s/)
  assert.equal(caddyfile('https://bots.example.com').split('\n')[0], 'bots.example.com {')
  assert.doesNotMatch(caddyfile('https://bots.example.com'), /auto_https|:80 /)
  assert.match(caddyfile('https://bots.example.com'), /\n:8787 \{\n\tencode zstd gzip\n\treverse_proxy openhut:8787 \{/)
})

test('the address must be an HTTPS domain, kept as its origin', () => {
  assert.equal(checkAddress('https://Bots.Example.com/setup?x=1'), 'https://bots.example.com')
  assert.equal(checkAddress('https://box.tail1.ts.net:8443/'), 'https://box.tail1.ts.net:8443')
  for (const bad of ['http://bots.example.com', 'https://10.0.0.4', 'https://localhost', 'bots.example.com', 'https://a.example.com {\n}']) assert.throws(() => checkAddress(bad), { status: 400 }, bad)
})

test('an address with a port is served by the person\'s own HTTPS proxy, so Caddy gets no certificate for it', () => {
  assert.equal(caddyfile('https://box.tail1.ts.net:8443'), caddyfile(undefined))
})
