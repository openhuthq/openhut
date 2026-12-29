import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { renderDocument } from '@tanstack/markdown/html'
import { parseMarkdown } from '@tanstack/markdown/parser'
import { bullets, media, settled } from '../../src/lib/markdown.ts'

const html = (text: string) => renderToStaticMarkup(createElement(Markdown, { remarkPlugins: [remarkGfm] }, settled(text)))

test('a finished table renders as a table, with its inline code', () => {
  const out = html('Versions:\n\n| Page | Says |\n|---|---|\n| Install | `curl x \\| sh` |\n')
  assert.match(out, /<table>.*<th>Page<\/th>.*<td><code>curl x \| sh<\/code><\/td>/s)
})

test('while streaming, a table waits until its delimiter row is in, so its header never shows as a line of pipes first', () => {
  assert.equal(settled('Versions:\n\n| Page | Says |\n'), 'Versions:\n')
  assert.equal(settled('Versions:\n\n| Page | Says |\n|---|--'), 'Versions:\n')
  assert.equal(settled('Versions:\n\n| Pa'), 'Versions:\n')
  assert.equal(settled('| a | b |\n|---|---|\n| 1 | 2'), '| a | b |\n|---|---|\n| 1 | 2')
  assert.doesNotMatch(html('Versions:\n\n| Page | Says |\n'), /\|/)
})

test('fenced code keeps its language class, and a half-streamed fence already renders as a code block', () => {
  assert.match(html('```ts\nconst a = 1\n```'), /<pre><code class="language-ts">const a = 1\n<\/code><\/pre>/)
  const partial = '```ts\nconst answer = await fetch(url)\n| not a table'
  assert.equal(settled(partial), partial)
  assert.match(html(partial), /<pre><code class="language-ts">const answer = await fetch\(url\)\n\| not a table/)
})

test('task lists render checkboxes', () => {
  assert.match(html('- [x] Read the site\n- [ ] Open the PR'), /<ul class="contains-task-list">.*<input type="checkbox" disabled="" checked=""\/> Read the site/s)
})

test('"•" lines a bot writes become a real list instead of running into one paragraph, but not inside code', () => {
  const out = html(bullets('3. Missing:\n   • webhooks\n   • Discord\n\n```\n• kept\n```'))
  assert.match(out, /<li>Missing:\n<ul>\n<li>webhooks<\/li>\n<li>Discord<\/li>/)
  assert.match(out, /<code>• kept\n<\/code>/)
})

test('a MEDIA line for a home file becomes an image, anything else stays text', () => {
  assert.equal(media('Done.\nMEDIA:/opt/data/home/pr748/empty-routines.png'), 'Done.\n![](/opt/data/home/pr748/empty-routines.png)')
  assert.equal(media('  MEDIA: ~/shots/after.jpg  '), '![](~/shots/after.jpg)')
  assert.equal(media('MEDIA:/etc/passwd.png'), 'MEDIA:/etc/passwd.png')
  assert.equal(media('See MEDIA:/opt/data/home/a.png inline'), 'See MEDIA:/opt/data/home/a.png inline')
})

test('stars with spaces around them stay stars, as in a schedule or a sum', () => {
  const chat = (text: string) => renderDocument(parseMarkdown(text))
  assert.equal(chat('0 9 * * 1-5'), '<p>0 9 * * 1-5</p>')
  assert.equal(chat('2 * 3 * 4 is *not* 9'), '<p>2 * 3 * 4 is <em>not</em> 9</p>')
})
