import '../tmp.ts'
import { createHash, randomUUID } from 'node:crypto'
import { mkdtempSync, symlinkSync } from 'node:fs'
import { enableCompileCache } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import pg from 'pg'
import { blankDatabase } from '../blank-db.ts'

// Each test file loads the same app code in a new process, so keep it compiled between them.
enableCompileCache(join(import.meta.dirname, '../../node_modules/.cache/compiled'))
process.env.OPENHUT_DATA = mkdtempSync(join(tmpdir(), 'openhut-test-'))
process.env.AGENTD_SOCK = join(process.env.OPENHUT_DATA, 'no-agentd.sock')
process.env.OPENHUT_MODEL = 'test'
process.env.OPENHUT_CLOUD_URL ??= 'http://127.0.0.1:9'
process.env.OPENHUT_API_URL ??= 'http://127.0.0.1:9'
process.env.OPENHUT_AGENT_API = 'http://127.0.0.1:18649'
process.env.OPENHUT_DEV_KEY_SHA256 = createHash('sha256').update('test-key').digest('hex')
process.env.OPENHUT_DURABLE_INLINE = '1'
process.env.OPENHUT_NEW_TEAMS = 'true'

const server = process.env.OPENHUT_TEST_POSTGRES
if (server) {
  const name = `test_${randomUUID().replaceAll('-', '')}`
  const client = new pg.Client({ connectionString: server })
  await client.connect()
  await client.query(`create database ${name}`)
  await client.end()
  process.env.DATABASE_URL = Object.assign(new URL(server), { pathname: `/${name}` }).href
} else {
  process.env.OPENHUT_INSTALL_DIR = mkdtempSync(join(tmpdir(), 'openhut-install-'))
  symlinkSync(await blankDatabase(), join(process.env.OPENHUT_INSTALL_DIR, 'pglite-template.tar.gz'))
}
