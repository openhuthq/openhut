import { test } from 'node:test'
import assert from 'node:assert/strict'
import { plainLine, turnsOf } from '../../src/threads/reply.ts'

const at = (ms: number) => `msg_${(1_800_000_000_000 + ms).toString(36).padStart(9, '0')}abc`

test('an answer to a job counts from what woke the bot, not from its first word', () => {
  const parts = [{ type: 'data-work', data: { ms: 2_000, calls: [] } }]
  assert.deepEqual(turnsOf({ id: at(9_000), parts, metadata: { mainWork: true, inputIds: [at(0)] } }), [{ startedAt: 1_800_000_000_000, ms: 9_000 }])
  assert.deepEqual(turnsOf({ id: at(9_000), parts }), [{ startedAt: 1_800_000_009_000, ms: 2_000 }])
  const turns = [{ startedAt: 1, ms: 2 }]
  assert.equal(turnsOf({ id: at(9_000), parts, metadata: { turns } }), turns)
})

test('one line of markdown has no marks, and no bullets', () => {
  assert.equal(plainLine('- **Fixed** the [list](https://x.y)\n- `npm test` passes'), 'Fixed the list npm test passes')
})
