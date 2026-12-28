import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appState } from '../src/team-app.ts'

test('one link follows the published app across drafts, updates and unpublishing', () => {
  const state = (live: number | null, version = 1) => appState({ live, version, slug: 'launch' }, 'internal.example.com')
  assert.equal(state(null).url, undefined)
  assert.equal(state(1).url, 'https://launch.internal.example.com')
  assert.deepEqual(state(1, 2), { ...state(1), update: true, status: 'Live · Update ready' })
  assert.equal(state(2, 2).url, state(1).url)
  assert.equal(state(null, 2).status, 'Draft')
})
