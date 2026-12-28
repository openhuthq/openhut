import { test } from 'node:test'
import assert from 'node:assert/strict'
import { outgoing } from '../../../src/features/threads/outgoing.ts'

const picked = { kind: 'message' as const, id: 'msg_1', name: 'Ops', text: 'Two are late' }
const app = { kind: 'app' as const, id: 'art_1', name: 'Orders' }
const given = { text: 'Hello', from: 'typed' as const, busy: false, files: false, last: 'msg_9' }

test('"stop" stops a running reply, also with a message picked, but not with a file or when nothing runs', () => {
  assert.equal(outgoing({ ...given, text: 'Stop!', busy: true }), 'stop')
  assert.equal(outgoing({ ...given, text: 'stop', busy: true, picked }), 'stop')
  assert.equal(outgoing({ ...given, text: 'stop', busy: true, from: 'dictated' }), 'stop')
  assert.deepEqual(outgoing({ ...given, text: 'stop', busy: true, files: true }), { replyTo: undefined, typedAfter: undefined })
  assert.equal(outgoing({ ...given, text: 'stop', helped: true }), 'stop')
  assert.deepEqual(outgoing({ ...given, text: 'yes', helped: true }), { replyTo: undefined, typedAfter: 'msg_9' })
  assert.deepEqual(outgoing({ ...given, text: 'stop' }), { replyTo: undefined, typedAfter: 'msg_9' })
})

test('a typed yes answers the last question, unless a message is picked or a reply is running', () => {
  assert.deepEqual(outgoing({ ...given, text: 'yes', app }), { replyTo: undefined, typedAfter: 'msg_9' })
  assert.deepEqual(outgoing({ ...given, text: 'yes', picked }), { replyTo: picked, typedAfter: undefined })
  assert.deepEqual(outgoing({ ...given, text: 'yes', app, busy: true }), { replyTo: undefined, typedAfter: undefined })
  assert.deepEqual(outgoing({ ...given, text: 'yes', from: 'dictated', app }), { replyTo: app, typedAfter: undefined })
})

test('a message goes to the picked message first, then the open app, and a card’s button to neither', () => {
  assert.deepEqual(outgoing({ ...given, picked, app }), { replyTo: picked, typedAfter: undefined })
  assert.deepEqual(outgoing({ ...given, app }), { replyTo: app, typedAfter: undefined })
  assert.deepEqual(outgoing({ ...given, from: 'card', picked, app }), {})
})
