import { test } from 'node:test'
import assert from 'node:assert/strict'
import { linkedPage, linkedPages, pageCards, withoutPageLines } from '../../src/threads/page-links.ts'

const url = 'https://cloud.openhut.dev/acme/bots/ag_1/a/art_one'

test('finds each page a reply links, in a thread too', () => {
  assert.deepEqual(linkedPages(`[One](${url}) ${url} [Two](/bots/ag_1/threads/th_2/a/art_two)`), ['art_one', 'art_two'])
  assert.equal(linkedPage('/agents/ag_1/a/art_old'), 'art_old')
  assert.equal(linkedPage('/bots/ag_1'), undefined)
})

test('drops a line that is only a page’s link, and keeps a link in a sentence', () => {
  assert.equal(withoutPageLines(`Done.\n\n[Preview all 24](${url}).\n\nAll tests passed.`), 'Done.\n\nAll tests passed.')
  assert.equal(withoutPageLines(`Done.\n\n**[Preview](${url})**`), 'Done.')
  assert.equal(withoutPageLines(url), '')
  assert.equal(withoutPageLines(`See [the page](${url}) first.`), `See [the page](${url}) first.`)
  assert.equal(withoutPageLines(`- [Preview](${url})\n- Notes`), `- [Preview](${url})\n- Notes`)
  assert.equal(withoutPageLines('One\n\n\n\nTwo'), 'One\n\n\n\nTwo')
})

test('shows a page’s card once while replies keep linking it, and always for a link on its own line', () => {
  const text = `Updated [the tracker](${url}).`
  assert.deepEqual(pageCards({ text, made: [], before: [] }), ['art_one'])
  assert.deepEqual(pageCards({ text, made: [], before: ['art_one'] }), [])
  assert.deepEqual(pageCards({ text, made: ['art_one'], before: [] }), [])
  assert.deepEqual(pageCards({ text: `Done.\n\n${url}`, made: [], before: ['art_one'] }), ['art_one'])
})
