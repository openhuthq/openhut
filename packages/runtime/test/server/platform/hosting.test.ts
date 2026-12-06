import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.OPENHUT_INSTALL_DIR = mkdtempSync(join(tmpdir(), 'openhut-hosting-'))
process.env.UPDATES = 'self'
const { config, HOSTING_FILE, readHosting } = await import('../../../src/server/platform/config.ts')

test('hosting settings come from the file over the environment, and a change is picked up without a restart', () => {
  assert.deepEqual([config.publicUrl, config.updatesManaged, config.behindProxy, config.exposed], [undefined, false, false, false])
  writeFileSync(HOSTING_FILE, 'PUBLIC_URL=https://cloud.openhut.dev/acme\nUPDATES=managed\nCLOUD_URL=https://cloud.openhut.dev/\nOPENHUT_BIND=0.0.0.0\n# a note\nNOT_OURS=1\nOWNER_EMAIL=Boss@Example.com\n')
  assert.equal(readHosting(), true)
  assert.equal(readHosting(), false)
  assert.deepEqual([config.publicUrl, config.updatesManaged, config.cloudUrl, config.ownerEmail, config.exposed, config.cloudProxySha256, config.behindProxy], ['https://cloud.openhut.dev/acme', true, 'https://cloud.openhut.dev', 'boss@example.com', true, undefined, false])
  writeFileSync(HOSTING_FILE, 'CLOUD_PROXY_SECRET_SHA256=abc\n')
  assert.equal(readHosting(), true)
  assert.deepEqual([config.publicUrl, config.updatesManaged, config.behindProxy], [undefined, false, true])
})
