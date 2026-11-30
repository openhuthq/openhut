import { test } from 'node:test'
import assert from 'node:assert/strict'
import { joinsOf, matching, mentionAt, withMentions } from '../../../src/features/threads/members.ts'

test('an agent joins once, where it is first tagged or first replies', () => {
  const joins = joinsOf({ lead: 'egg', messages: [
    { role: 'user', metadata: { author: 'mo@x.dev' } },
    { role: 'assistant', metadata: { answered: 'm1' } },
    { role: 'user', metadata: { to: ['ci', 'egg'] } },
    { role: 'assistant', metadata: { agentId: 'ci' } },
    { role: 'assistant', metadata: { agentId: 'db' } },
    { role: 'assistant', metadata: { agentId: 'db' } },
  ] })
  assert.deepEqual(joins, [
    { before: [], after: [] },
    { before: [], after: [] },
    { before: [], after: ['ci'] },
    { before: [], after: [] },
    { before: ['db'], after: [] },
    { before: [], after: [] },
  ])
})

test('the @ picker opens on a word that starts with @ right before the caret', () => {
  assert.deepEqual(mentionAt({ text: 'hey @ci', caret: 7 }), { query: 'ci', start: 4 })
  assert.deepEqual(mentionAt({ text: '@', caret: 1 }), { query: '', start: 0 })
  assert.equal(mentionAt({ text: 'mo@ci', caret: 5 }), null)
  assert.equal(mentionAt({ text: '@ci fixer', caret: 9 }), null)
})

test('agents match by name, names whose word starts with the query first', () => {
  const agents = [{ name: 'Docs Writer' }, { name: 'CI Fixer' }, { name: 'Pipeline Report' }]
  assert.deepEqual(matching({ agents, query: 'r' }).map((each) => each.name), ['Pipeline Report', 'Docs Writer', 'CI Fixer'])
  assert.deepEqual(matching({ agents, query: 'ci' }).map((each) => each.name), ['CI Fixer'])
})

test('tags of known agents become mention links, the longest name first', () => {
  const agents = [{ id: 'ci', name: 'CI' }, { id: 'cif', name: 'CI Fixer' }]
  assert.equal(withMentions({ text: 'That’s yours. @CI Fixer can you take it? mo@CI', agents }), 'That’s yours. [@CI Fixer](#@cif) can you take it? mo@CI')
  assert.equal(withMentions({ text: '@CI and @Nobody', agents }), '[@CI](#@ci) and @Nobody')
})
