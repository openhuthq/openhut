import { test } from 'node:test'
import assert from 'node:assert/strict'
import { routeOf } from '../../src/app/routes.ts'
import { askPath, botPath, artifactPath, threadRoute } from '../../src/config/paths.ts'

test('asking for a change opens the bot\'s chat with the app in the address', () => {
  const at = new URL(askPath({ botId: 'ag_1', artifactId: 'art_1' }), 'https://app.openhut.dev')
  assert.deepEqual(routeOf(at.pathname), { page: 'bot', botId: 'ag_1', dialog: undefined, detail: undefined })
  assert.equal(at.searchParams.get('app'), 'art_1')
  assert.equal(askPath({ botId: 'ag_1' }), '/bots/ag_1')
})

test('botPath round-trips through routeOf', () => {
  const path = botPath({ botId: 'ag 1', dialog: 'skills', detail: 'sk/2' })
  assert.deepEqual(routeOf(path), { page: 'bot', botId: 'ag 1', dialog: 'skills', detail: 'sk/2' })
})

test('a thread from another channel has its own path, and the bot\'s own chat stays on the bot\'s', () => {
  assert.equal(threadRoute({ botId: 'ag_1', threadId: 'ag_1' }), '/bots/ag_1')
  assert.deepEqual(routeOf(threadRoute({ botId: 'ag_1', threadId: 'th 2' })), { page: 'bot', botId: 'ag_1', dialog: undefined, detail: undefined, threadId: 'th 2' })
  assert.deepEqual(routeOf('/bots/ag_1/threads'), { page: 'missing' })
})

test('an open artifact lives in the path, beside the thread it was opened from', () => {
  assert.deepEqual(routeOf('/bots/ag_1/a/art_1'), { page: 'bot', botId: 'ag_1', dialog: undefined, detail: undefined, artifactId: 'art_1' })
  assert.deepEqual(routeOf('/bots/ag_1/threads/th_1/a/art_1'), { page: 'bot', botId: 'ag_1', dialog: undefined, detail: undefined, threadId: 'th_1', artifactId: 'art_1' })
  assert.equal(artifactPath({ botId: 'ag_1', threadId: 'ag_1', artifactId: 'art_1' }), '/bots/ag_1/a/art_1')
  assert.deepEqual(routeOf(artifactPath({ botId: 'ag_1', threadId: 'th_1', artifactId: 'art 1' })).artifactId, 'art 1')
  assert.deepEqual(routeOf('/bots/ag_1/a'), { page: 'missing' })
})

test('Customize first opens a draft bot in Customize, which a dismiss deletes', () => {
  assert.deepEqual(routeOf(botPath({ botId: 'ag_1', dialog: 'customize', detail: 'draft' })), { page: 'bot', botId: 'ag_1', dialog: 'customize', detail: 'draft' })
})

test('private detail paths preserve encoded IDs and reject extra segments', () => {
  for (const dialog of ['webhooks', 'routines', 'skills'] as const) {
    const input = { botId: 'ag_0', dialog, detail: 'item/2' }
    const path = botPath(input)
    assert.deepEqual(routeOf(path), { page: 'bot', ...input })
    assert.deepEqual(routeOf(path + '/extra'), { page: 'missing' })
  }
  assert.deepEqual(routeOf('/bots/ag_0/memory'), { page: 'bot', botId: 'ag_0', dialog: 'memory', detail: undefined })
  assert.deepEqual(routeOf('/connections/new/%zz'), { page: 'connections' })
  assert.deepEqual(routeOf('/bots/ag_0/skills/%zz'), { page: 'missing' })
})
