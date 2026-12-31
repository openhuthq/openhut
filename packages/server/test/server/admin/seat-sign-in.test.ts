import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import { claudeHost } from '../../../src/server/admin/seat-sign-in.ts'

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
