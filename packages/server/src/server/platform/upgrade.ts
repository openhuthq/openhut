import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { PGlite } from '@electric-sql/pglite'
import { config } from './config.ts'
import { log } from './events.ts'

const BACKUPS = join(config.dataDir, 'backups')
const VERSION_FILE = join(config.dataDir, 'pglite.version')
const LOOP = join(config.dataDir, 'loop.sqlite')
const KEEP = 2

export const upgrade = {
  async backUp(pglite: PGlite): Promise<void> {
    const last = existsSync(VERSION_FILE) ? readFileSync(VERSION_FILE, 'utf8').trim() : 'before-versions'
    if (last === config.build || existsSync(backupFile(last)) || !await hasTables(pglite)) return
    await upgrade.save({ pglite, build: last })
  },

  async save({ pglite, build }: { pglite: PGlite; build: string }): Promise<string> {
    mkdirSync(BACKUPS, { recursive: true, mode: 0o700 })
    const file = backupFile(build)
    writeFileSync(`${file}.tmp`, Buffer.from(await (await pglite.dumpDataDir('gzip')).arrayBuffer()), { mode: 0o600 })
    renameSync(`${file}.tmp`, file)
    if (existsSync(LOOP)) copyLoop(join(BACKUPS, `loop-${build}.sqlite`))
    for (const prefix of ['pglite-', 'loop-']) {
      for (const old of readdirSync(BACKUPS).filter((name) => name.startsWith(prefix) && !name.endsWith('.tmp')).sort((a, b) => mtime(b) - mtime(a)).slice(KEEP)) rmSync(join(BACKUPS, old))
    }
    log.info({ event: 'db.backed_up', file, build })
    return file
  },

  done(): void {
    writeFileSync(VERSION_FILE, config.build)
  },

  async syncSequences(exec: (text: string) => Promise<void>): Promise<void> {
    await exec(`do $$ declare r record; begin
      for r in select table_name, column_name from information_schema.columns where table_schema = 'public' and column_default like 'nextval(%' loop
        execute format('select setval(pg_get_serial_sequence(%L, %L), coalesce((select max(%I) from public.%I), 0) + 1, false)', 'public.' || r.table_name, r.column_name, r.column_name, r.table_name);
      end loop;
    end $$`)
  },
}

async function hasTables(pglite: PGlite): Promise<boolean> {
  return (await pglite.query(`select 1 from information_schema.tables where table_schema = 'public' limit 1`)).rows.length > 0
}

function copyLoop(file: string): void {
  rmSync(file, { force: true })
  const loop = new DatabaseSync(LOOP)
  try { loop.exec(`vacuum into '${file.replaceAll("'", "''")}'`) } finally { loop.close() }
}

const backupFile = (build: string): string => join(BACKUPS, `pglite-${build}.tar.gz`)

function mtime(name: string): number {
  return statSync(join(BACKUPS, name)).mtimeMs
}
