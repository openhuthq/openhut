import { test } from 'node:test'
import assert from 'node:assert/strict'
import { joinsOf, matching, mentionAt, mentionBefore, mentionParts, taggedAgents, withMentions } from '../../../src/features/threads/members.ts'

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

test('tags of known agents become chips with the whole name, the longest name first, any case', () => {
  const agents = [{ id: 'ci', name: 'CI', discordUserId: null }, { id: 'cif', name: 'CI Fixer', discordUserId: null }, { id: 'log', name: 'Log Watcher', discordUserId: null }]
  assert.equal(withMentions({ text: 'That’s yours. @CI Fixer can you take it? mo@CI', agents }), 'That’s yours. [@CI Fixer](#@cif) can you take it? mo@CI')
  assert.equal(withMentions({ text: '@CI and @Nobody, (@log watcher), "@ci fixer" @CI Fixers', agents }), '[@CI](#@ci) and @Nobody, ([@Log Watcher](#@log)), "[@CI Fixer](#@cif)" [@CI](#@ci) Fixers')
})

test('Discord mentions never show raw: bots become their agent, people and the rest a plain chip', () => {
  const agents = [{ id: 'cif', name: 'CI Fixer', discordUserId: '111' }]
  assert.deepEqual(mentionParts({ text: '<@111> and <@!111>, ask <@222> in <#333> or ping <@&444>', agents }),
    [{ chip: '@CI Fixer', agentId: 'cif' }, ' and ', { chip: '@CI Fixer', agentId: 'cif' }, ', ask ', { chip: '@someone' }, ' in ', { chip: '#channel' }, ' or ping ', { chip: '@role' }])
})

test('mentions the server resolved chip whole: people, roles and channels', () => {
  const mentions = [{ id: '1', kind: 'person' as const, name: 'Mo Abu' }, { id: '2', kind: 'role' as const, name: 'on-call' }, { id: '3', kind: 'channel' as const, name: 'eng-ops' }]
  assert.deepEqual(mentionParts({ text: '@Mo Abu pings <@&2> in <#3>, cc @Mo, mail mo@Mo Abu', agents: [], mentions }),
    [{ chip: '@Mo Abu' }, ' pings ', { chip: '@on-call' }, ' in ', { chip: '#eng-ops' }, ', cc @Mo, mail mo@Mo Abu'])
})

test('a new thread gets the agents tagged in its first message, first tagged leads', () => {
  const agents = [{ id: 'ag_ops', name: 'Ops', discordUserId: null }, { id: 'ag_growth', name: 'Growth', discordUserId: null }, { id: 'ag_cos', name: 'Chief of Staff', discordUserId: null }]
  assert.deepEqual(taggedAgents({ text: '@Growth and @Chief of Staff, ask @Growth again', agents }), ['ag_growth', 'ag_cos'])
  assert.deepEqual(taggedAgents({ text: 'mail me@Ops.com about @Sara', agents }), [])
})

test('Backspace right after a whole @mention takes the whole mention, with the space after it', () => {
  const names = ['Chief of Staff', 'Chief', 'Ops']
  assert.equal(mentionBefore({ text: '@Chief of Staff ', caret: 16, names }), 0)
  assert.equal(mentionBefore({ text: '@Chief of Staff', caret: 15, names }), 0)
  assert.equal(mentionBefore({ text: 'ask @Ops ', caret: 9, names }), 4)
  assert.equal(mentionBefore({ text: '@Chief of Staff hi', caret: 18, names }), null)
  assert.equal(mentionBefore({ text: 'mo@Ops', caret: 6, names }), null)
  assert.equal(mentionBefore({ text: '@Chief of Staff  ', caret: 17, names }), null)
})
