import { test } from 'node:test'
import assert from 'node:assert/strict'
import { placeKey, placeName, samePlace } from '../../src/lib/places.ts'

test('a place is named with a # in chat apps and matched by chat and thread', () => {
  const room = { platform: 'discord', chat_id: '1180', chat_name: 'on-call' }
  assert.equal(placeName(room), '#on-call')
  assert.equal(placeName({ platform: 'telegram', chat_id: '5', chat_name: 'Ops group' }), 'Ops group')
  assert.ok(samePlace(room, { ...room, chat_name: 'renamed' }))
  assert.ok(!samePlace(room, { ...room, thread_id: '9' }))
  assert.ok(!samePlace(room, null))
  assert.equal(placeKey({ ...room, thread_id: '9' }), 'discord:1180:9')
})
