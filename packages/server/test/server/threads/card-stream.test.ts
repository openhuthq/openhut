import test from 'node:test'
import assert from 'node:assert/strict'
import { type UIMessageChunk } from 'ai'
import { pipeCards } from '../../../src/server/threads/card-stream.ts'

const shown = async (deltas: string[]) => {
  const chunks: UIMessageChunk[] = [{ type: 'text-start', id: 't1' }, ...deltas.map((delta) => ({ type: 'text-delta' as const, id: 't1', delta })), { type: 'text-end', id: 't1' }]
  const said: string[] = []
  for await (const chunk of pipeCards(ReadableStream.from(chunks) as ReadableStream<UIMessageChunk>)) said.push(chunk.type === 'text-delta' ? chunk.delta : `<${chunk.type}>`)
  return said
}

test('words show as they come, also after a backtick or a brace', async () => {
  const words = ['`a.py', '` is ready', ' with ', '{x}', ' and ', '`b', '`.\n', '```js\n', 'const', ' a = ', '{\n', '}\n', '```\n', '{ a', ' }']
  assert.deepEqual(await shown(words), ['<text-start>', ...words, '<text-end>'])
})

test('a card never shows as text, with or without its fence, however it is cut', async () => {
  const patch = '{"op":"add","path":"/root","value":"c"}\n'
  const cards = ['<text-end>', '<data-spec>', '<data-spec>']
  const said = `Ready.\n\`\`\`spec\n${patch}\n${patch}\`\`\`\nBye {"you"}`
  const want = ['Ready.\n', ...cards, '<text-start>', 'Bye {"you"}', '<text-end>']
  for (const cut of [[said], [...said]]) assert.equal((await shown(cut)).join(''), `<text-start>${want.join('')}`)
  assert.equal((await shown([`Here:\`\`\`spec\n${patch}\`\`\`\nBye`])).join(''), '<text-start>Here:<text-end><data-spec><text-start>Bye<text-end>')
  assert.deepEqual(await shown([patch.trim()]), ['<text-start>', '<text-end>', '<data-spec>'])
  assert.deepEqual(await shown(['{"a"', ': 1}']), ['<text-start>', '{"a": 1}', '<text-end>'])
})
