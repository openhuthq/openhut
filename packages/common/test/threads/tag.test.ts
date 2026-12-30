import { test } from 'node:test'
import assert from 'node:assert/strict'
import { helperIn, matching } from '../../src/threads/tag.ts'

test('bots match by name, names whose word starts with the query first', () => {
  const bots = [{ name: 'Docs Writer' }, { name: 'CI Fixer' }, { name: 'Pipeline Report' }]
  assert.deepEqual(matching({ bots, query: 'r' }).map((each) => each.name), ['Pipeline Report', 'Docs Writer', 'CI Fixer'])
  assert.deepEqual(matching({ bots, query: 'ci' }).map((each) => each.name), ['CI Fixer'])
})

test('a tagged teammate answers, also when the chat’s own bot is tagged', () => {
  const bots = [{ id: 'a', name: 'Support' }, { id: 'b', name: 'Ops' }]
  const who = (text: string) => helperIn({ text, bots, lead: 'a' })?.id
  assert.deepEqual([who('@Ops check it'), who('@Support ask @Ops'), who('Check it')], ['b', 'b', undefined])
})
