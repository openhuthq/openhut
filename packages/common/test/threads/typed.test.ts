import test from 'node:test'
import assert from 'node:assert/strict'
import { isStop, isYes } from '../../src/threads/typed.ts'

test('stop counts only when it is the whole message, in any case and with any punctuation', () => {
  for (const text of ['stop', 'Stop', 'STOP!!', ' stop. ', '"stop"']) assert.equal(isStop(text), true, text)
  for (const text of ['', 'stop it', 'please stop', 'stopped', 'non-stop', 'stop the deploy', 'stop stop']) assert.equal(isStop(text), false, text)
})

test('yes counts only when it is plain: a quoted, doubting, crossed out or thumbs-down yes is not an answer', () => {
  for (const text of ['yes', 'Yes.', 'YES!', ' yes ', 'yes,']) assert.equal(isYes(text), true, text)
  for (const text of ['', 'y', 'yes please', 'yes, but only the first', 'yesterday', 'no', 'oh yes', '> yes\nno', 'yes?', 'yes!?', '> yes', '"yes"', '!yes', '~~yes~~', 'yes 👎', 'yes ❌', 'yes 🤔']) assert.equal(isYes(text), false, text)
})
