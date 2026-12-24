import { test } from 'node:test'
import assert from 'node:assert/strict'
import { placeKey, placeName, samePlace, sourceOf, type SourcedThread } from '../../src/lib/places.ts'

const thread = (origin?: SourcedThread['origin']): SourcedThread => ({ id: 'th_1', object: 'thread', agentId: 'ag_1', lead: 'ag_1', members: ['ag_1'], title: 'Disk full', preview: '', createdAt: '2026-11-26T10:00:00Z', updatedAt: '2026-11-26T10:00:00Z', origin, mirrors: [] })

test('every thread says where it came from, in the words people know', () => {
  assert.deepEqual(sourceOf(thread({ platform: 'discord', label: 'bots-humans', url: 'https://discord.com/x' })), { platform: 'discord', word: 'Discord', label: '#bots-humans' })
  assert.deepEqual(sourceOf(thread({ platform: 'webhook', label: 'DigitalOcean Postgres alerts' })), { platform: 'webhook', word: 'Webhook', label: 'DigitalOcean Postgres alerts' })
  assert.deepEqual(sourceOf(thread({ platform: 'routine', label: '' })), { platform: 'routine', word: 'Routine', label: 'Routine' })
  assert.deepEqual(sourceOf(thread({ platform: 'app', label: 'anything' })), { platform: 'app', word: 'Web', label: 'Web' })
  assert.equal(sourceOf(thread()).label, 'Web')
})

test('a place is named with a # in chat apps and matched by chat and thread', () => {
  const room = { platform: 'discord', chat_id: '1180', chat_name: 'on-call' }
  assert.equal(placeName(room), '#on-call')
  assert.equal(placeName({ platform: 'telegram', chat_id: '5', chat_name: 'Ops group' }), 'Ops group')
  assert.ok(samePlace(room, { ...room, chat_name: 'renamed' }))
  assert.ok(!samePlace(room, { ...room, thread_id: '9' }))
  assert.ok(!samePlace(room, null))
  assert.equal(placeKey({ ...room, thread_id: '9' }), 'discord:1180:9')
})
