import test from 'node:test'
import assert from 'node:assert/strict'
import { HALF_TAG, withoutTags } from '../../src/threads/tags.ts'

const text = (value: string) => ({ type: 'text', value })
const html = (value: string) => ({ type: 'html', value })
const shown = (...children: Parameters<typeof withoutTags>[0][]) => {
  const node = { type: 'paragraph', children }
  withoutTags(node)
  return node.children
}

test('tags around words go, and a tag a bot talks about stays', () => {
  assert.deepEqual(shown(text('H<sub>2</sub>O, x<sup>12</sup> and x<sup>n</sup><br/>\nNext')), [text('H2O, x¹² and x^n\nNext')])
  assert.deepEqual(shown(text('<kbd>.</kbd>')), [text('.')])
  for (const kept of ['Use the <div> tag.', 'Array<p>', 'Promise<b>x', 'the "<b>" tag', 'the </div> is missing', 'Wrap it in <b>', 'a<b', 'for (i=0;i<b', '<YourName>']) assert.deepEqual(shown(text(kept)), [text(kept)])
})

test('code keeps its tags', () => {
  const code = { type: 'inlineCode', value: '<b>x</b>' }
  assert.deepEqual(shown(text('Type '), code), [text('Type '), code])
})

test('both readers of Markdown give the same words', () => {
  const there = { type: 'emphasis', children: [text('there')] }
  const want = [text('hi '), there, text('')]
  assert.deepEqual(shown(text('<p dir="rtl">hi '), there, text('</p>')), want)
  assert.deepEqual(shown(html('<p dir="rtl">'), text('hi '), there, html('</p>')), want)
  assert.deepEqual(shown(text('Use the '), html('<div>'), text(' tag')), [text('Use the <div> tag')])
  assert.deepEqual(shown(text('un<b>'), there, text('</b>able<sup>'), there, text('</sup>')), [text('un'), there, text('able'), there, text('')])
  assert.deepEqual(shown({ type: 'paragraph', children: [text('</details>')] }), [])
})

test('a break in a table cell breaks the line, also in a heading cell and in a list', () => {
  const cell = (value: string) => ({ type: 'tableCell', children: [text(value)] })
  const list = (value: string) => ({ type: 'list', items: [{ type: 'listItem', children: [{ type: 'table', header: [cell(value)], rows: [[cell(value)]] }] }] })
  const node = list('a<br>b')
  withoutTags(node)
  assert.deepEqual(node, list('a\nb'))
})

test('a tag that is still being written does not show', () => {
  for (const half of ['Hi <', 'Hi <stro', 'Hi </stron', 'Hi <p dir="rt', 'Hi <br', 'Hi <b>']) assert.equal(half.replace(HALF_TAG, ''), 'Hi ')
  assert.equal('a < b and c'.replace(HALF_TAG, ''), 'a < b and c')
})

test('a folded section shows its title in bold, on one line or two', () => {
  const title = [{ type: 'strong', children: [text('Good to know')] }]
  for (const written of ['<details>\n<summary>Good to know</summary>', '<details><summary> Good to know </summary>', '<summary>Good to know</summary>']) assert.deepEqual(shown(text(written)), title)
  assert.deepEqual(shown(text('<summary><b>Good to know</b></summary>\nMore words')), [...title, text('\nMore words')])
  assert.deepEqual(shown(html('<details>'), text('\n'), html('<summary>'), text('Good to know'), html('</summary>')), title)
})
