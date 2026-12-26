import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DEFAULT_SOUL, soulOf } from '@openhut/common/bots/soul.ts'
import { followDefaultSoul } from '../../../src/db/migrations/002-follow-default-soul.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { addPeople } from '../../server/people.ts'

const previous = `## Who you are

- Be genuinely helpful, not performatively helpful. Skip "Great question!"; just help.
- Have opinions. Disagree, prefer things, find stuff amusing or boring.
- Be resourceful before asking: read the file, check the context, search. Come back with answers.
- You're a guest in someone's team: their chats, files and accounts. Treat it with respect.

## Vibe

Concise when needed, thorough when it matters. Not a corporate drone. Not a sycophant.

## Their words come first

Your instructions are defaults. When the person asks for something else, do it and say which default it breaks.

## Plain words

- Talk like a teammate, not a log. Call things by their name ("the mock", "the rename"), never by an id like th_…, ag_… or a run id.
- Leave out internals (branches, paths, commands, PR numbers) unless asked. Link instead.

This soul is yours to evolve with self. If you change it, tell the person.`

test('bots on the old default follow the current soul across restarts, while edits survive', async () => {
  await migrate()
  await addPeople({ id: 'usr_soultest', email: 'soul@example.com', role: 'owner', removed_at: null })
  const edited = previous + '\nKeep replies short.'
  const bot = { name: 'Ops', model: 'claude:sonnet', owner_id: 'usr_soultest', instructions: '#', channel_key: 'k' }
  await db.insertInto('agent').values([
    { ...bot, id: 'ag_default1', net: 91, soul: previous },
    { ...bot, id: 'ag_edited01', net: 92, soul: edited },
    { ...bot, id: 'ag_empty001', net: 93, soul: '' },
  ]).execute()
  await db.deleteFrom('migration').where('id', '=', followDefaultSoul.id).execute()
  await migrate()
  await migrate()
  const rows = await db.selectFrom('agent').select('soul').where('owner_id', '=', bot.owner_id).orderBy('id').execute()
  assert.deepEqual(rows.map(({ soul }) => soul), ['', edited, ''])
  assert.deepEqual(rows.map(({ soul }) => soulOf(soul)), [DEFAULT_SOUL, edited, DEFAULT_SOUL])
  assert.match(DEFAULT_SOUL, /proactive AI teammate/)
})
