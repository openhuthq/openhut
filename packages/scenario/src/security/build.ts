import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { build } from 'esbuild'
import { markSvg } from '../../../common/src/brand/mark.ts'

const file = (name: string) => new URL(name, import.meta.url)
const bundle = await build({
  entryPoints: [`${import.meta.dirname}/page.ts`], bundle: true, write: false, platform: 'browser',
})
const template = await readFile(file('page.html'), 'utf8')
const fig = await readFile(file('../../../common/src/brand/art/fig.svg'), 'utf8')
const html = template.replace('<!-- hut -->', markSvg('currentColor')).replace('<!-- fig -->', () => fig)
const target = file('../../dist/security.html')
await mkdir(new URL('.', target), { recursive: true })
await writeFile(target, html.replace('/* bundle */', () => bundle.outputFiles[0].text))
console.log(target.href)
