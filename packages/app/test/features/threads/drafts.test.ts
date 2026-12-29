import { test } from 'node:test'
import assert from 'node:assert/strict'
import { draftOf, keepDraft, keepPicked, pickedOf } from '../../../src/features/threads/drafts.ts'

test('what you typed stays with its chat, and goes when you clear it', () => {
  keepDraft({ threadId: 'ops', text: 'Make it blue' })
  assert.deepEqual(['ops', 'sales'].map(draftOf), ['Make it blue', ''])
  keepDraft({ threadId: 'ops', text: '' })
  assert.equal(draftOf('ops'), '')
})

test('the message you picked to reply to is kept with its chat until it is sent or removed', () => {
  const picked = { kind: 'message' as const, id: 'msg_1', name: 'Ops', text: 'Two are late', agentId: 'ops' }
  keepPicked({ threadId: 'sales', picked })
  assert.deepEqual(pickedOf('sales'), picked)
  assert.equal(pickedOf('ops'), undefined)
  keepPicked({ threadId: 'sales' })
  assert.equal(pickedOf('sales'), undefined)
})
