import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

// Include the docs we actually prerender, not search indexes or redirect aliases.
export async function docUrls(out: string): Promise<string[]> {
  const urls: string[] = []
  async function visit(path: string) {
    const dir = join(out, path)
    const entries = await readdir(dir, { withFileTypes: true })
    if (entries.some((entry) => entry.isFile() && entry.name === 'index.html')) {
      const file = join(dir, 'index.html')
      const html = await readFile(file, 'utf8')
      const url = `${path}/`
      if (!/name=["']robots["'][^>]*\bnoindex\b/i.test(html)) {
        urls.push(url)
        if (!/<link\b[^>]*\brel=["']canonical["']/i.test(html)) {
          await writeFile(file, html.replace('</head>', `<link rel="canonical" href="https://openhut.dev/${url}"></head>`))
        }
      }
    }
    for (const entry of entries) if (entry.isDirectory() && /^[a-z0-9-]+$/.test(entry.name) && entry.name !== 'assets' && entry.name !== '404') await visit(`${path}/${entry.name}`)
  }
  await visit('docs').catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT' || error.path !== join(out, 'docs')) throw error
  })
  return urls.length ? urls.sort() : ['docs/']
}
