import assert from 'node:assert/strict'
import { test } from 'node:test'
import { linkPlain, shortUrl } from '../../src/threads/plain-links.ts'

const hrefs = (value: string) => {
  const node = { type: 'paragraph', children: [{ type: 'text', value }] as { type: string; value?: string; href?: string; children?: { type: string; value: string }[] }[] }
  linkPlain(node)
  assert.equal(node.children.map((child) => child.value ?? child.children![0]!.value).join(''), value, 'the words stay the same')
  return node.children.flatMap((child) => child.href ?? [])
}

test('a www address and an email are links, without the punctuation after them', () => {
  assert.deepEqual(hrefs('See www.example.org, (www.a.co/b_c?d=1) and write hello@example.com.'), ['https://www.example.org', 'https://www.a.co/b_c?d=1', 'mailto:hello@example.com'])
})

test('an address keeps its port, its query and the brackets that are its own', () => {
  assert.deepEqual(hrefs('www.a.co:8080/x www.a.co?x=1, www.a.co#top. (www.a.co/wiki/A_(b)) **www.a.co/**'), ['https://www.a.co:8080/x', 'https://www.a.co?x=1', 'https://www.a.co#top', 'https://www.a.co/wiki/A_(b)', 'https://www.a.co/'])
})

test('words that only look like one stay words', () => {
  for (const text of ['@Scout knows', 'a@b', 'v1.2.3', 'www.', 'Hi']) assert.deepEqual(hrefs(text), [])
})

test('a link keeps its own address, and code is left alone', () => {
  const link = { type: 'link', href: 'https://a.co', children: [{ type: 'text', value: 'www.b.co' }] }
  const node = { type: 'paragraph', children: [link, { type: 'inlineCode', value: 'www.c.co' }] }
  linkPlain(node)
  assert.deepEqual(node.children, [{ type: 'link', href: 'https://a.co', children: [{ type: 'text', value: 'www.b.co' }] }, { type: 'inlineCode', value: 'www.c.co' }])
})

test('odd text never holds up the chat', () => {
  const began = process.cpuUsage()
  for (const odd of ['a.'.repeat(20_000), 'a-'.repeat(20_000), 'a@a.'.repeat(10_000), `www.${'a.'.repeat(20_000)}`, `www.a.co/${').'.repeat(20_000)}`]) hrefs(odd)
  assert.ok(process.cpuUsage(began).user < 1_000_000)
})

test('a long address is short in a sentence', () => assert.equal(shortUrl('https://www.example.com/dashboards/launch/overview/today'), 'example.com/dashboards/launch/overview…'))
