import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseMarkdown } from '@tanstack/markdown'
import { bareSources } from '../../src/lib/bare-sources.ts'

const pull = (id: number) => `[#${id}](https://github.com/nodejs/node/pull/${id})`

function read(text: string): string {
  const document = parseMarkdown(text)
  bareSources(document)
  const words: string[] = []
  JSON.stringify(document, (key, value) => { if (key === 'value') words.push(value); return value })
  return words.join('')
}

test('sources drawn as chips lose the brackets and commas around them', () => {
  assert.equal(read(`Fixed. (${pull(12)})`), 'Fixed. #12')
  assert.equal(read(`Fixed. (${pull(12)}, ${pull(14)}, ${pull(15)}) Done (${pull(16)}).`), 'Fixed. #12 #14 #15 Done #16.')
  assert.equal(read('- See ([docs.github.com](https://docs.github.com/en)).'), 'See docs.github.com.')
  assert.equal(read(`| Fix |\n|---|\n| Login (${pull(12)}) |`), 'FixLogin #12')
})

test('brackets around anything else stay, code included', () => {
  assert.equal(read(`Fixed (see ${pull(12)})`), 'Fixed (see #12)')
  assert.equal(read('Read ([the notes](https://github.com/a/b))'), 'Read (the notes)')
  assert.equal(read('Task ([#12](https://example.com/12))'), 'Task (#12)')
  assert.equal(read('Our site ([www.example.com](https://www.example.com)) is up'), 'Our site (www.example.com) is up')
  assert.equal(read(`(${pull(12)} and more)`), '(#12 and more)')
  const code = `\`\`\`md\n- Fixed (${pull(12)})\n\`\`\``
  assert.equal(read(code), `- Fixed (${pull(12)})`)
})
