import { cp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { writePages } from './pages/render.ts'

const ROOT = join(import.meta.dirname, '..')
const OUT = join(ROOT, 'dist')

await rm(OUT, { recursive: true, force: true })
await cp(join(ROOT, 'public'), OUT, { recursive: true })
// The docs (packages/docs) are prerendered to static files and served at /docs/. `npm run deploy` builds them first.
await cp(join(ROOT, '..', 'docs', 'dist', 'client'), join(OUT, 'docs'), { recursive: true })
// The phone's launcher (scan, Your huts, Can't reach) is the App served at /phone/, so phones get it at each release, not each App Store build.
await cp(join(ROOT, '..', 'app', 'dist'), join(OUT, 'phone'), { recursive: true })
const launcher = join(OUT, 'phone', 'index.html')
await writeFile(launcher, (await readFile(launcher, 'utf8')).replace(/(\s(?:src|href)=["'])\/(?!\/)/g, '$1/phone/'))
const pages = await writePages({ out: OUT, illustration: await readFile(join(ROOT, 'src', 'pages', 'self-improving.svg'), 'utf8') })
console.log(`site: the home page, ${pages.length} solution and template pages, the blog, the brand page and the docs in ${OUT}`)
