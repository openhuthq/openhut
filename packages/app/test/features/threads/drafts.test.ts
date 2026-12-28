import { test } from 'node:test'
import assert from 'node:assert/strict'
import { draftOf, keepDraft, keepPicked, pickedOf } from '../../../src/features/threads/drafts.ts'

test('text typed about one app never turns up under another app or in the plain chat', () => {
  const chat = { threadId: 'ops', draftKey: 'ops' }
  const first = { threadId: 'ops', draftKey: 'ops:art_1' }
  const second = { threadId: 'ops', draftKey: 'ops:art_2' }
  keepDraft({ ...chat, text: 'Make it' })
  keepDraft({ ...first, text: draftOf(first) })
  assert.equal(draftOf(chat), 'Make it')
  keepDraft({ ...first, text: 'Make it blue' })
  assert.deepEqual([chat, first, second].map(draftOf), ['', 'Make it blue', ''])
  keepDraft({ ...second, text: 'Add a total' })
  keepDraft({ ...first, text: '' })
  assert.deepEqual([chat, first, second].map(draftOf), ['', '', 'Add a total'])
})

test('the message you picked to reply to is kept with its chat until it is sent or removed', () => {
  const picked = { kind: 'message' as const, id: 'msg_1', name: 'Ops', text: 'Two are late', agentId: 'ops' }
  keepPicked({ threadId: 'sales', picked })
  assert.deepEqual(pickedOf('sales'), picked)
  assert.equal(pickedOf('ops'), undefined)
  keepPicked({ threadId: 'sales' })
  assert.equal(pickedOf('sales'), undefined)
})
