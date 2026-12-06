import { writeFileSync } from 'node:fs'
import { migrate, pglite } from './db.ts'

const out = process.argv[2]
if (!out) throw new Error('Usage: OPENHUT_DATA=<empty dir> node db-template.ts <out.tar.gz>')
await migrate()
writeFileSync(out, Buffer.from(await (await pglite.dumpDataDir('gzip')).arrayBuffer()))
await pglite.close()
