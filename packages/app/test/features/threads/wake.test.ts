import { test } from 'node:test'
import assert from 'node:assert/strict'
import { furthest, shouldResume, unsavedReply } from '../../../src/features/threads/wake.ts'

test('a stale active turn cannot restart a completed reply while its snapshot is delayed', () => {
  const gap = { turn: 'm2', completed: 'm2', resuming: null, stored: new Set(['m1']) }
  assert.equal(shouldResume(gap), false)
  assert.equal(shouldResume({ ...gap, completed: null, stored: new Set(['m1', 'm2']) }), false)
  assert.equal(shouldResume({ ...gap, turn: 'm3' }), true)
})

test('resume once on reload and allow retry after an interrupted resume', () => {
  const reload = { turn: 'm2', completed: null, resuming: null, stored: new Set(['m1']) }
  assert.equal(shouldResume(reload), true)
  assert.equal(shouldResume({ ...reload, resuming: 'm2' }), false)
  assert.equal(shouldResume(reload), true)
})

test('a partial reply survives Stop only until its own saved row arrives', () => {
  const partial = { id: 'reply', text: 'First words' }
  const stored = new Set(['user', 'other bot'])
  assert.equal(unsavedReply(undefined, stored), undefined)
  assert.equal(unsavedReply(partial, stored), partial)
  stored.add(partial.id)
  assert.equal(unsavedReply(partial, stored), undefined)
})

test('a reply from an archived chat never shows in the new one', () => {
  const reply = { id: 'msg_0my7n1sk9Zu' }
  assert.equal(unsavedReply(reply, new Set(['msg_0my7n1sh6', 'msg_0my7n24us'])), reply)
  assert.equal(unsavedReply(reply, new Set(['msg_0my7n24us'])), undefined)
})

test('a reply being read again keeps what was on screen until it catches up', () => {
  const part = (text: string) => ({ id: 'a', parts: [{ type: 'text', text }] })
  const [left, start, on] = [part('Hello there'), part('Hel'), part('Hello there, you')]
  assert.equal(furthest({ left, turn: 'a' }), left)
  assert.equal(furthest({ live: start, left, turn: 'a' }), left)
  assert.equal(furthest({ live: on, left, turn: 'a' }), on)
  assert.equal(furthest({ live: start, left, turn: 'b' }), start)
  assert.equal(furthest({ live: start }), start)
})
