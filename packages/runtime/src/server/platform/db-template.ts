import { writeFileSync } from 'node:fs'
import { migrate, store } from './db.ts'

const out = process.argv[2]
if (!out) throw new Error('Usage: OPENHUT_DATA=<empty dir> node db-template.ts <out.tar.gz>')
if (store.kind !== 'pglite') throw new Error('The template is a PGlite folder, so run this without DATABASE_URL.')
await migrate()
writeFileSync(out, Buffer.from(await (await store.pglite.dumpDataDir('gzip')).arrayBuffer()))
await store.pglite.close()
