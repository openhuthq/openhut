import { test } from 'node:test'
import assert from 'node:assert/strict'
import { routeOf } from '../../src/app/routes.ts'
import { agentPath, artifactPath, goneAgentPath, threadRoute } from '../../src/config/paths.ts'

test('every screen has one path and the dialog lives in it', () => {
  assert.deepEqual(routeOf('/'), { page: 'home', adding: false })
  assert.deepEqual(routeOf('/agents'), { page: 'home', adding: false })
  assert.deepEqual(routeOf('/new'), { page: 'home', adding: true })
  assert.deepEqual(routeOf('/agents/ag_1'), { page: 'agent', agentId: 'ag_1', dialog: undefined, detail: undefined })
  assert.deepEqual(routeOf('/agents/ag_1/skills/pdf'), { page: 'agent', agentId: 'ag_1', dialog: 'skills', detail: 'pdf' })
  assert.deepEqual(routeOf('/agents/ag_1/skills'), { page: 'agent', agentId: 'ag_1', dialog: 'skills', detail: undefined })
  assert.deepEqual(routeOf('/agents/ag_1/setup/memory'), { page: 'agent', agentId: 'ag_1', dialog: 'setup', detail: 'memory' })
  assert.deepEqual(routeOf('/agents/ag_1/computer'), { page: 'agent', agentId: 'ag_1', dialog: 'computer', detail: undefined })
  assert.deepEqual(routeOf('/connections/new/postgres'), { page: 'connections' })
  assert.deepEqual(routeOf('/inbox'), { page: 'inbox' })
  assert.deepEqual(routeOf('/home'), { page: 'inbox' })
  assert.deepEqual(routeOf('/work'), { page: 'work' })
  assert.deepEqual(routeOf('/tasks'), { page: 'work' })
  assert.deepEqual(routeOf('/issues'), { page: 'missing' })
  assert.deepEqual(routeOf('/settings'), { page: 'settings', tab: '' })
  assert.deepEqual(routeOf('/settings/updates'), { page: 'settings', tab: 'updates' })
  assert.deepEqual(routeOf('/agents/ag_1/does/x'), { page: 'missing' })
  assert.deepEqual(routeOf('/people'), { page: 'missing' })
})

test('agentPath round-trips through routeOf', () => {
  const path = agentPath({ agentId: 'ag 1', dialog: 'skills', detail: 'sk/2' })
  assert.deepEqual(routeOf(path), { page: 'agent', agentId: 'ag 1', dialog: 'skills', detail: 'sk/2' })
})

test('a deleted or missing agent sends you home, where the first agent opens', () => {
  assert.equal(goneAgentPath({ agentId: 'ag_1', listed: ['ag_2', 'ag_3'] }), '/')
  assert.equal(goneAgentPath({ agentId: 'ag_1', listed: [] }), '/')
  assert.equal(goneAgentPath({ agentId: 'ag_1', listed: ['ag_1'] }), undefined)
})

test('a thread from another channel has its own path, and the agent\'s own chat stays on the agent\'s', () => {
  assert.equal(threadRoute({ agentId: 'ag_1', threadId: 'ag_1' }), '/agents/ag_1')
  assert.deepEqual(routeOf(threadRoute({ agentId: 'ag_1', threadId: 'th 2' })), { page: 'agent', agentId: 'ag_1', dialog: undefined, detail: undefined, threadId: 'th 2' })
  assert.deepEqual(routeOf('/agents/ag_1/threads'), { page: 'missing' })
  assert.deepEqual(routeOf('/threads/new'), { page: 'new-thread' })
})

test('an open artifact lives in the path, beside the thread it was opened from', () => {
  assert.deepEqual(routeOf('/agents/ag_1/a/art_1'), { page: 'agent', agentId: 'ag_1', dialog: undefined, detail: undefined, artifactId: 'art_1' })
  assert.deepEqual(routeOf('/agents/ag_1/threads/th_1/a/art_1'), { page: 'agent', agentId: 'ag_1', dialog: undefined, detail: undefined, threadId: 'th_1', artifactId: 'art_1' })
  assert.equal(artifactPath({ agentId: 'ag_1', threadId: 'ag_1', artifactId: 'art_1' }), '/agents/ag_1/a/art_1')
  assert.deepEqual(routeOf(artifactPath({ agentId: 'ag_1', threadId: 'th_1', artifactId: 'art 1' })).artifactId, 'art 1')
  assert.deepEqual(routeOf('/agents/ag_1/a'), { page: 'missing' })
})

test('Customize first opens a draft agent in Customize, which a dismiss deletes', () => {
  assert.deepEqual(routeOf(agentPath({ agentId: 'ag_1', dialog: 'customize', detail: 'draft' })), { page: 'agent', agentId: 'ag_1', dialog: 'customize', detail: 'draft' })
})

test('private detail paths preserve encoded IDs and reject extra segments', () => {
  for (const dialog of ['webhooks', 'routines', 'skills'] as const) {
    const input = { agentId: 'ag_0', dialog, detail: 'item/2' }
    const path = agentPath(input)
    assert.deepEqual(routeOf(path), { page: 'agent', ...input })
    assert.deepEqual(routeOf(path + '/extra'), { page: 'missing' })
  }
  assert.deepEqual(routeOf('/agents/ag_0/memory'), { page: 'agent', agentId: 'ag_0', dialog: 'memory', detail: undefined })
  assert.deepEqual(routeOf('/connections/new/%zz'), { page: 'connections' })
  assert.deepEqual(routeOf('/agents/ag_0/skills/%zz'), { page: 'missing' })
})
