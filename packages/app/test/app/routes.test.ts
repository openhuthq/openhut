import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hasParentEntry, linkToken, needsNoModel, routeOf } from '../../src/app/routes.ts'
import { askPath, botPath, artifactPath, goneBotPath, threadRoute } from '../../src/config/paths.ts'

test('every screen has one path and the dialog lives in it', () => {
  assert.deepEqual(routeOf('/'), { page: 'home', adding: false })
  assert.deepEqual(routeOf('/bots'), { page: 'home', adding: false })
  assert.deepEqual(routeOf('/new'), { page: 'home', adding: true })
  assert.deepEqual(routeOf('/bots/ag_1'), { page: 'bot', botId: 'ag_1', dialog: undefined, detail: undefined })
  assert.deepEqual(routeOf('/bots/ag_1/skills/pdf'), { page: 'bot', botId: 'ag_1', dialog: 'skills', detail: 'pdf' })
  assert.deepEqual(routeOf('/bots/ag_1/skills'), { page: 'bot', botId: 'ag_1', dialog: 'skills', detail: undefined })
  assert.deepEqual(routeOf('/bots/ag_1/setup/memory'), { page: 'bot', botId: 'ag_1', dialog: 'setup', detail: 'memory' })
  assert.deepEqual(routeOf('/bots/ag_1/computer'), { page: 'bot', botId: 'ag_1', dialog: 'computer', detail: undefined })
  assert.deepEqual(routeOf('/connections/new/postgres'), { page: 'connections' })
  assert.deepEqual(routeOf('/inbox'), { page: 'inbox' })
  assert.deepEqual(routeOf('/home'), { page: 'inbox' })
  assert.deepEqual(routeOf('/apps/app_1'), { page: 'apps', appId: 'app_1' })
  assert.deepEqual(routeOf('/issues'), { page: 'missing' })
  assert.deepEqual(routeOf('/settings'), { page: 'settings', tab: '' })
  assert.deepEqual(routeOf('/settings/updates'), { page: 'settings', tab: 'updates' })
  assert.deepEqual(routeOf('/bots/ag_1/does/x'), { page: 'missing' })
  assert.deepEqual(routeOf('/people'), { page: 'missing' })
})

test('a team without a model can still reach its apps and settings', () => {
  for (const path of ['/apps', '/apps/app_1', '/settings', '/settings/mcp', '/connections/new/postgres']) assert.ok(needsNoModel(routeOf(path)), path)
  for (const path of ['/', '/new', '/inbox', '/bots/ag_1']) assert.ok(!needsNoModel(routeOf(path)), path)
})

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

test('a deleted or missing bot sends you home, where the first bot opens', () => {
  assert.equal(goneBotPath({ botId: 'ag_1', listed: ['ag_2', 'ag_3'] }), '/')
  assert.equal(goneBotPath({ botId: 'ag_1', listed: [] }), '/')
  assert.equal(goneBotPath({ botId: 'ag_1', listed: ['ag_1'] }), undefined)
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

test('malformed public links do not throw before the app can show a page', () => {
  for (const prefix of ['/invite/', '/share/']) {
    assert.equal(linkToken(prefix), undefined)
    assert.equal(linkToken(prefix + '%E0%A4%A'), undefined)
    assert.equal(linkToken(prefix + 'one%2Ftwo'), 'one/two')
  }
})

test('thread Back reuses the actual parent entry and replaces a direct or unrelated entry', () => {
  const parent = botPath({ botId: 'two words' })
  for (const from of [parent, parent + '?open=threads']) assert.equal(hasParentEntry(from, parent), true)
  for (const from of [undefined, null, {}, '/', '/work', parent + '2', parent + '/threads/a']) assert.equal(hasParentEntry(from, parent), false)
})

test('a main ID in a child URL mounts one main chat, including artifact routes', () => {
  for (const suffix of ['', '/a/art_1']) {
    assert.deepEqual(routeOf('/bots/ag_1/threads/ag_1' + suffix), routeOf('/bots/ag_1' + suffix))
    assert.deepEqual(routeOf('/bots/ag_1/threads/ag%5F1' + suffix), routeOf('/bots/ag_1' + suffix))
  }
})
