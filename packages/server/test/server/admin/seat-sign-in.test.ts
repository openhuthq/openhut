import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import { claudeHost, refusal, roomFor, seatToken, signInLink, stateOf } from '../../../src/server/admin/seat-sign-in.ts'

const URL = 'https://claude.com/cai/oauth/authorize?code=true&client_id=9d1c250a-e61b-44d9-88ed-5944d1962f5e&response_type=code&redirect_uri=https%3A%2F%2Fplatform.claude.com%2Foauth%2Fcode%2Fcallback&scope=user%3Ainference&code_challenge=abc&code_challenge_method=S256&state=xyz'

test('the sign-in link comes whole from the terminal hyperlink, not the wrapped text', () => {
  const out = `\x1b[2mBrowser didn't open? Use the url below to sign in\x1b[22m\r\n\x1b]8;id=1jg14s;${URL}\x1b\\${URL.slice(0, 80)}\x1b]8;;\x1b\\\r\nPaste code here if prompted >`
  assert.equal(signInLink(out), URL)
  assert.equal(signInLink('Paste code here if prompted >'), undefined)
})

test('the seat token is found through terminal colours and carriage returns', () => {
  const token = `sk-ant-oat01-${'a1B2_c-'.repeat(14)}AA`
  assert.equal(seatToken(`\x1b[32m✓ Long-lived authentication token created successfully!\x1b[39m\r\n\r\nYour OAuth token (valid for 1 year):\r\n\r\n\x1b[1m${token}\x1b[22m\r\n\r\nStore this token securely.`), token)
  assert.equal(seatToken('OAuth error: invalid code'), undefined)
})

test('a refused code says why in plain words', () => {
  assert.match(refusal('OAuth error: Invalid code. Please make sure the full code was copied Press Enter to retry.'), /^Claude didn't accept that code\. It may be incomplete, expired or already used\./)
  assert.match(refusal("That code wasn't accepted. Press Enter to retry."), /^Claude didn't accept that code\./)
  assert.equal(refusal('OAuth error: This organization is disabled. Press Enter to retry.'), 'Claude said: This organization is disabled. Start again to get a new code.')
  assert.match(refusal(''), /^Claude didn't answer\./)
})

test('twenty people can sign in at once, and three when the machine is short of memory', () => {
  assert.equal(roomFor(4 * 1024 ** 3), 20)
  assert.equal(roomFor(1024 ** 3), 3)
})

test('a pasted code names its sign-in by the state after the #', () => {
  assert.equal(stateOf(URL), 'xyz')
})

test('the image downloads Claude for the sign-in once, checks it, and drops an older one', async (t) => {
  const body = Buffer.from('#!/bin/sh\necho claude\n')
  let served = 0
  const site = createServer((_req, res) => { served++; res.end(body) }).listen(0)
  t.after(() => site.close())
  const url = `http://127.0.0.1:${(site.address() as AddressInfo).port}/claude`
  const dir = mkdtempSync(join(tmpdir(), 'claude-host-'))
  writeFileSync(join(dir, 'claude-old'), 'old')
  const sha256 = createHash('sha256').update(body).digest('hex')
  const bin = await claudeHost({ url, sha256 }, dir)
  assert.equal(await claudeHost({ url, sha256 }, dir), bin)
  assert.equal(served, 1)
  assert.deepEqual(readdirSync(dir), [`claude-${sha256}`])
  assert.deepEqual(readFileSync(bin), body)
  assert.equal(statSync(bin).mode & 0o111, 0o111)
  await assert.rejects(claudeHost({ url, sha256: '0'.repeat(64) }, dir), (err: { status: number }) => err.status === 503)
})
