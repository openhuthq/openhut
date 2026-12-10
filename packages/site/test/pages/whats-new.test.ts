import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cp, mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { writePages } from '../../src/pages/render.ts'
import { changelogEntries, MARKER, visualOf } from '../../src/pages/whats-new.ts'

const PUBLIC = new URL('../../public/', import.meta.url)

test('changelog entries with a first line read in order, newest first', async () => {
  const entries = changelogEntries(await readFile(new URL('changelog.html', PUBLIC), 'utf8'))
  assert.ok(entries.length >= 6)
  for (const entry of entries) for (const field of Object.values(entry)) assert.ok(field.length > 0, entry.id)
  assert.equal(new Set(entries.map((entry) => entry.id)).size, entries.length)
  assert.deepEqual(entries.map((entry) => entry.date), entries.map((entry) => entry.date).toSorted().reverse())
})

test('the home page shows the six newest changelog entries in order, each linking to its entry', async () => {
  assert.ok((await readFile(new URL('index.html', PUBLIC), 'utf8')).includes(MARKER))
  const out = await mkdtemp(join(tmpdir(), 'site-'))
  await cp(PUBLIC, out, { recursive: true })
  await writePages({ out, illustration: '<svg></svg>' })
  const home = await readFile(join(out, 'index.html'), 'utf8')
  assert.ok(!home.includes(MARKER))
  const entries = changelogEntries(await readFile(join(out, 'changelog.html'), 'utf8'))
  const shown = [...home.matchAll(/<a class="nw-card" href="\/changelog#([^"]+)"><span class="nw-ico"[\s\S]*?<\/span><b>([^<]+)<\/b>/g)].map(([, id, title]) => ({ id, title }))
  assert.deepEqual(shown, entries.slice(0, 6).map(({ id, title }) => ({ id, title: title.replace(/&/g, '&amp;') })))
  assert.ok(home.includes('href="/changelog">See the changelog →</a>'))
  const cards = [...home.matchAll(/<a class="nw-card"[^>]*>([\s\S]*?)<\/a>/g)].map(([, card]) => card)
  assert.equal(cards.length, 6)
  for (const card of cards) assert.match(card, /^<span class="nw-ico" aria-hidden="true">(<span class="nw-mark"><svg[\s\S]*?<\/svg><\/span>|<img class="nw-mark nw-face" [^>]+>)+<\/span><b>/)
})

test('every changelog entry has a picture', async () => {
  const html = await readFile(new URL('changelog.html', PUBLIC), 'utf8')
  const bare = [...html.matchAll(/<article class="item[^"]*" id="([^"]+)"[^>]*>([\s\S]*?)<\/article>/g)].filter(([, , body]) => !body.includes('<figure')).map(([, id]) => id)
  assert.deepEqual(bare, [])
})

test('a card shows the marks of its entry, and a fallback when an entry has none or an unknown one', () => {
  const brands = new Set(['claude'])
  const faces = new Set(['support'])
  assert.match(visualOf({ icon: ['brand:claude', 'face:support', 'icon:mic'], brands, faces }), /#lg-claude[\s\S]*\/faces\/support\.svg[\s\S]*<svg width="16"/)
  for (const icon of [[], ['brand:nope', 'icon:nope', 'face:nope', 'nonsense']]) assert.match(visualOf({ icon, brands, faces }), /<span class="nw-ico" aria-hidden="true"><span class="nw-mark"><svg /)
})
