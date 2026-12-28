import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'

// Creating a PGlite database from nothing takes seconds, loading a blank one a fraction of that. The blank one holds no
// OpenHut tables, so each test still runs the real migrations. It is kept per PGlite version in node_modules.
export async function blankDatabase(): Promise<string> {
  const pkg = join(dirname(fileURLToPath(import.meta.resolve('@electric-sql/pglite'))), '..')
  const { version } = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8')) as { version: string }
  const cache = join(import.meta.dirname, '../node_modules/.cache')
  const path = join(cache, `blank-pglite-${version}.tar`)
  if (existsSync(path)) return path
  mkdirSync(cache, { recursive: true })
  const db = await PGlite.create()
  const mine = `${path}.${process.pid}`
  try {
    writeFileSync(mine, Buffer.from(await (await db.dumpDataDir('none')).arrayBuffer()))
    renameSync(mine, path)
  } finally {
    rmSync(mine, { force: true })
    await db.close()
  }
  return path
}
