import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { writePages } from '../../src/pages/render.ts'

const slug = 'ai-assistants-vs-company-bots'
const articleUrl = `https://openhut.dev/blog/${slug}`

test('publishes the article and blog index as linked canonical pages', async () => {
  const out = await mkdtemp(join(tmpdir(), 'site-blog-'))
  try {
    await cp(new URL('../../public', import.meta.url), out, { recursive: true })
    await mkdir(join(out, 'docs', 'install'), { recursive: true })
    await writeFile(join(out, 'docs', 'index.html'), '<html><head><title>Docs</title></head><body></body></html>')
    await writeFile(join(out, 'docs', 'install', 'index.html'), '<html><head><title>Install</title></head><body></body></html>')
    await writePages({ out, illustration: '<svg/>' })
    const home = await readFile(join(out, 'index.html'), 'utf8')
    assert.match(home, /<nav class="sn-links"[^>]*>[\s\S]*?href="\/blog"[^>]*>Blog<\/a>\s*<\/nav>/)
    const index = await readFile(join(out, 'blog.html'), 'utf8')
    assert.match(index, /rel="canonical" href="https:\/\/openhut\.dev\/blog"/)
    assert.match(index, /<ul class="bl-posts"[^>]*>\s*<li>\s*<article class="bl-row">/)
    assert.match(index, /<time datetime="2026-12-08">December 8, 2026<\/time>/)
    assert.ok(index.includes(`href="/blog/${slug}"`))
    assert.match(index, /<span class="bl-tag">AI agents<\/span>/)
    const article = await readFile(join(out, 'blog', `${slug}.html`), 'utf8')
    assert.ok(article.includes(`rel="canonical" href="${articleUrl}"`))
    assert.match(article, /property="og:type" content="article"/)
    assert.match(article, /<span class="bl-author">Mo AbuAboud<\/span>/)
    assert.doesNotMatch(article, /<a\b[^>]*>\s*Mo AbuAboud\s*<\/a>/)
    assert.doesNotMatch(article, /Start with Standup Summary|noindex/)
    assert.ok(article.indexOf('class="bl-cover"') < article.indexOf('id="comparison"'))
    const schema = JSON.parse(article.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)![1])
    assert.equal(schema['@type'], 'BlogPosting')
    assert.equal(schema.author.name, 'Mo AbuAboud')
    assert.equal(schema.mainEntityOfPage, articleUrl)
    const sitemap = await readFile(join(out, 'sitemap.xml'), 'utf8')
    for (const url of ['https://openhut.dev/blog', articleUrl, 'https://openhut.dev/docs/install/']) {
      assert.equal(sitemap.split(`<loc>${url}</loc>`).length, 2)
    }
    assert.match(await readFile(join(out, 'docs', 'install', 'index.html'), 'utf8'), /rel="canonical" href="https:\/\/openhut\.dev\/docs\/install\/"/)
    assert.match(await readFile(join(out, 'robots.txt'), 'utf8'), /^Sitemap: https:\/\/openhut\.dev\/sitemap\.xml$/m)
  } finally {
    await rm(out, { recursive: true, force: true })
  }
})
