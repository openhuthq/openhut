import { test } from 'node:test'
import assert from 'node:assert/strict'
import { paced, readyUpTo, type Paced } from '../../src/threads/paced.ts'

const ready = (text: string) => text.slice(0, readyUpTo(text))

test('text is ready in whole blocks: a title waits for its words, and code for its end', () => {
  assert.equal(ready('One line, still'), '')
  assert.equal(ready('First.\n\nSec'), 'First.\n\n')
  assert.equal(ready('- one\n- two\n- '), '- one\n')
  assert.equal(ready('- one\n- two\n- t'), '- one\n- two\n')
  assert.equal(ready('First.\n\n## Title\n\nWor'), 'First.\n\n')
  assert.equal(ready('First.\n\n```ts\nlet a\n\nlet b\n'), 'First.\n\n')
  assert.equal(ready('```ts\nlet a\n```\n'), '```ts\nlet a\n```\n')
})

// The times and texts T3 Code's own filter gives for this stream.
test('blocks show at most every 400 ms, and a pause of 800 ms shows all there is', () => {
  let was: Paced | undefined
  const at = (now: number, text: string) => { was = paced({ was, text, now }); return was.shown }
  assert.equal(at(0, 'One.'), '')
  assert.equal(at(500, 'One.\n\nThe'), 'One.\n\n')
  assert.equal(was!.due, 1300)
  assert.equal(at(600, 'One.\n\nThe next.\n\nA'), 'One.\n\n', 'a step came less than 400 ms ago')
  assert.equal(at(900, was!.text), 'One.\n\n', 'a re-render does not release a held block')
  assert.equal(was!.due, 1400)
  assert.equal(at(1400, was!.text), 'One.\n\nThe next.\n\nA')
  assert.equal(was!.due, undefined)
})
