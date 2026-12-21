import { test } from 'node:test'
import assert from 'node:assert/strict'
import { authoritative, grantList, settled } from '../../../src/lib/grant-list.ts'

test('Access requires both lists, handles a stale denial and never offers an existing grant', () => {
  const pending = { isFetching: true, isError: false }
  const apps = { ...pending, isFetching: false, data: [{ id: 'existing' }, { id: 'free' }] }
  const grants = { ...pending, isFetching: false, data: [{ connectionId: 'existing' }] }
  assert.equal(grantList(apps, pending, true).state, 'loading')
  assert.equal(grantList(pending, grants, true).state, 'loading')
  assert.equal(grantList(apps, { ...grants, isError: true }, true).state, 'error')
  assert.equal(grantList({ ...apps, isError: true }, grants, true).state, 'error')
  assert.equal(grantList(apps, { ...grants, data: [], isPlaceholderData: true }, true).state, 'loading')
  assert.equal(grantList({ ...apps, isPlaceholderData: true }, grants, true).state, 'loading')
  assert.equal(grantList(apps, { ...grants, isPaused: true }, true).writable, false)
  assert.equal(grantList({ ...apps, isPaused: true }, grants, true).writable, false)
  for (const canEdit of [true, false]) for (const isFetching of [true, false]) {
    const list = grantList(apps, { ...grants, isFetching }, canEdit)
    assert.equal(list.state, 'ready')
    assert.deepEqual(list.used, [apps.data[0]])
    assert.deepEqual(list.other, [apps.data[1]])
    assert.equal(list.writable, canEdit && !isFetching)
  }
})

test('nested access writes require fresh bot, grants and connection authority even with cached data', () => {
  const bot = { data: { canEdit: true, canManage: true }, isError: false, isFetching: false }
  assert.equal(authoritative(bot), true)
  for (const change of [{ isError: true }, { isPaused: true }, { isPlaceholderData: true }, { isFetching: true }, { data: undefined }]) {
    const stale = { ...bot, ...change }
    assert.equal(authoritative(stale), false)
  }
})

test('settled keeps confirmed bot access across background refetches while rejecting placeholders and errors', () => {
  const bot = { data: { id: 'ag_1', browser: true, canEdit: true }, isError: false, isFetching: false }
  assert.equal(settled(bot), true)
  assert.equal(settled({ ...bot, isFetching: true }), true)
  for (const change of [{ isError: true }, { isPaused: true }, { isPlaceholderData: true }, { data: undefined }]) {
    assert.equal(settled({ ...bot, ...change }), false)
  }
})
