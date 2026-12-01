import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cp, mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CARDS, writePages } from '../../src/pages/render.ts'
import { TEAMS } from '../../src/pages/copy.ts'
import { AGENTS } from '../../src/pages/agents.ts'

test('every catalog template gets a page, every team a solutions page, and every page is in the sitemap', async () => {
  const out = await mkdtemp(join(tmpdir(), 'site-'))
  await cp(new URL('../../public', import.meta.url), out, { recursive: true })
  const pages = await writePages({ out, illustration: '<svg class="si-test"></svg>' })
  assert.equal(CARDS.length, 31)
  assert.deepEqual(TEAMS.map((team) => CARDS.filter((card) => card.group === team).length), [8, 8, 5, 10])
  assert.equal(pages.length, CARDS.length + TEAMS.length)
  const sitemap = await readFile(join(out, 'sitemap.xml'), 'utf8')
  for (const page of pages) {
    const html = await readFile(join(out, `${page.path}.html`), 'utf8')
    assert.match(html, new RegExp(`<link rel="canonical" href="https://openhut.dev/${page.path}">`))
    assert.ok(sitemap.includes(`<loc>https://openhut.dev/${page.path}</loc>`), page.path)
  }
  for (const card of CARDS) {
    const html = await readFile(join(out, 'templates', `${card.id}.html`), 'utf8')
    for (const text of [AGENTS[card.id].post.text, AGENTS[card.id].remembered, `POST /webhooks/${card.id}`]) assert.ok(html.includes(text.replace(/&/g, '&amp;')), `${card.id}: ${text}`)
    assert.match(await readFile(join(out, 'faces', `${card.id}.svg`), 'utf8'), /^<svg /)
  }
  assert.deepEqual(Object.keys(AGENTS).sort(), CARDS.map((card) => card.id).sort())
  assert.ok((await readFile(join(out, 'templates', 'ci-fixer.html'), 'utf8')).includes(AGENTS['ci-fixer'].h1!))
  assert.match(await readFile(join(out, 'solutions', 'engineering.html'), 'utf8'), /class="si-test"/)
  for (const file of ['index.html', 'changelog.html']) {
    const html = await readFile(join(out, file), 'utf8')
    assert.ok(!html.includes('<!-- nav -->') && html.includes('id="solutions-menu"'), file)
  }
})
