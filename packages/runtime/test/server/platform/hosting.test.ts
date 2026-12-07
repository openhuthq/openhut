import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.OPENHUT_INSTALL_DIR = mkdtempSync(join(tmpdir(), 'openhut-hosting-'))
const { config, HOSTING_FILE, readHosting } = await import('../../../src/server/platform/config.ts')

test('the bind address comes from the hosting file, and other lines are ignored', () => {
  assert.equal(config.exposed, false)
  writeFileSync(HOSTING_FILE, 'OPENHUT_BIND=0.0.0.0\n# a note\nPUBLIC_URL=https://example.com\n')
  assert.equal(readHosting(), true)
  assert.equal(readHosting(), false)
  assert.equal(config.exposed, true)
})
