import { test } from 'node:test'
import assert from 'node:assert/strict'
import { draftOf, filesOf, keepDraft, keepFiles, keepPicked, pickedOf, startDraft } from '../../src/lib/drafts.ts'

test('what you typed stays with its chat, and goes when you clear it', () => {
  keepDraft({ threadId: 'ops', text: 'Make it blue' })
  assert.deepEqual(['ops', 'sales'].map(draftOf), ['Make it blue', ''])
  keepDraft({ threadId: 'ops', text: '\n\n' })
  assert.equal(draftOf('ops'), '', 'empty lines are not a draft')
})

test('a suggestion goes under what you typed, and takes the place of the last one you left alone', () => {
  Object.assign(globalThis, { dispatchEvent: () => true })
  startDraft({ threadId: 'growth', text: 'Learn how to ' })
  startDraft({ threadId: 'growth', text: 'Every Monday at 9am, ' })
  assert.equal(draftOf('growth'), 'Every Monday at 9am, ')
  keepDraft({ threadId: 'growth', text: 'Every Monday at 9am, send signups' })
  startDraft({ threadId: 'growth', text: 'Learn how to ' })
  assert.equal(draftOf('growth'), 'Every Monday at 9am, send signups\nLearn how to ')
  keepDraft({ threadId: 'support', text: 'Hi\nLearn how to ' })
  startDraft({ threadId: 'support', text: 'Learn how to ' })
  assert.equal(draftOf('support'), 'Hi\nLearn how to ', 'a suggestion kept from before a reload is not added again')
})

test('the message you picked to reply to is kept with its chat until it is sent or removed', () => {
  const picked = { kind: 'message' as const, id: 'msg_1', name: 'Ops', text: 'Two are late', agentId: 'ops' }
  keepPicked({ threadId: 'sales', picked })
  assert.deepEqual(pickedOf('sales'), picked)
  assert.equal(pickedOf('ops'), undefined)
  keepPicked({ threadId: 'sales' })
  assert.equal(pickedOf('sales'), undefined)
})

test('uploaded files wait with their chat until they are sent or removed', () => {
  const file = { object: 'file' as const, name: 'notes.txt', path: '/opt/data/home/uploads/notes.txt', size: 5, mediaType: 'text/plain' }
  keepFiles({ threadId: 'ops', files: [file] })
  assert.deepEqual([filesOf('ops'), filesOf('sales')], [[file], []])
  keepFiles({ threadId: 'ops', files: [] })
  assert.deepEqual(filesOf('ops'), [])
})
