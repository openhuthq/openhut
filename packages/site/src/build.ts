import { cp, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { writePages } from './pages/render.ts'

const ROOT = join(import.meta.dirname, '..')
const OUT = join(ROOT, 'dist')

await rm(OUT, { recursive: true, force: true })
await cp(join(ROOT, 'public'), OUT, { recursive: true })
// The docs (packages/docs) are prerendered to static files and served at /docs/. `npm run deploy` builds them first.
await cp(join(ROOT, '..', 'docs', 'dist', 'client'), join(OUT, 'docs'), { recursive: true })
const pages = await writePages({ out: OUT, illustration: await readFile(join(ROOT, 'src', 'pages', 'self-improving.svg'), 'utf8') })
console.log(`site: the home page, ${pages.length} solution and template pages, the blog, the brand page and the docs in ${OUT}`)
