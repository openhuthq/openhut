import { test } from 'node:test'
import assert from 'node:assert/strict'
import { matching } from '../../src/threads/tag.ts'

test('bots match by name, names whose word starts with the query first', () => {
  const bots = [{ name: 'Docs Writer' }, { name: 'CI Fixer' }, { name: 'Pipeline Report' }]
  assert.deepEqual(matching({ bots, query: 'r' }).map((each) => each.name), ['Pipeline Report', 'Docs Writer', 'CI Fixer'])
  assert.deepEqual(matching({ bots, query: 'ci' }).map((each) => each.name), ['CI Fixer'])
})
