import { test } from 'node:test'
import assert from 'node:assert/strict'
import { asks } from '../../../src/core/asks.ts'
import { ownTools } from '../../../src/core/skills.ts'
import { botService } from '../../../src/server/bots/bot-service.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { fakeAgentd, refresh, signIn } from '../../server/bots/signed-in.ts'
import { appWakes } from '../chat/app-wakes.ts'
import { addPeople } from '../../server/people.ts'

fakeAgentd()
await migrate()
await addPeople([
  { id: 'usr_aaboss0', email: 'boss@example.com', name: 'Boss', role: 'owner', removed_at: null },
  { id: 'usr_aamoooo', email: 'mo@example.com', name: 'Mo', role: 'member', removed_at: null },
  { id: 'usr_aabobbb', email: 'bob@example.com', name: 'Bob', role: 'member', removed_at: null },
])
signIn()
await refresh()
const mo = { id: 'usr_aamoooo', email: 'mo@example.com', role: 'member' as const }
const bob = { id: 'usr_aabobbb', email: 'bob@example.com', role: 'member' as const }
appWakes()
const asker = await botService.create({ actor: mo, name: 'Helper', shared: true, people: ['bob@example.com'] })
const ci = await botService.create({ actor: mo, name: 'CI Fixer', instructions: '# CI Fixer\n\nFix CI.', shared: true })
await refresh()
const app = { platform: 'api_server', chat_id: 'openhut-aasession' }
const idIn = (text: string) => /ask_[a-z0-9]+/.exec(text)?.[0] ?? ''

test('any bot can propose moving a routine, and only someone who may edit both bots can approve it', async () => {
  await db.insertInto('routine').values({ id: 'rt_aamove', agent_id: asker.id, name: 'Morning digest', origin: '{}', plan: 'Sum up the night.', cron: '0 9 * * *' }).execute()
  const asked = String(await ownTools().get('routine')!.tool.run({ id: 'rt_aamove', move_to: 'CI Fixer', description: 'CI Fixer owns the digest' }, { bot: { id: asker.id, owner_id: mo.id, net: 1 }, origin: app }))
  const id = idIn(asked)
  const agentOf = async () => (await db.selectFrom('routine').select('agent_id').where('id', '=', 'rt_aamove').executeTakeFirstOrThrow()).agent_id
  assert.equal(await agentOf(), asker.id, 'asking changes nothing')
  await assert.rejects(asks.approve({ actor: bob, id }), /Only mo@example\.com or an admin/)
  const done = await asks.approve({ actor: mo, id })
  assert.deepEqual([done.status, done.title], ['done', 'Moved Morning digest to CI Fixer'])
  assert.equal(await agentOf(), ci.id)
})

test('add_connection and the channel asks take another bot: anyone who uses the asker may answer, and the target\'s owner check decides', async () => {
  const connect = await asks.get({ actor: bob, id: idIn(await asks.create({ botId: asker.id, kind: 'add_connection', input: { kind: 'postgres', agent: 'CI Fixer' }, description: 'CI Fixer needs the database', origin: app })) })
  assert.deepEqual([connect.title, connect.anyone], ['Connect Postgres for CI Fixer', true])
  await assert.rejects(asks.approve({ actor: bob, id: connect.id, answer: { fields: { dsn: 'postgres://x@y/z' } } }), /Only mo@example\.com or an admin/)
  assert.equal(await db.selectFrom('connection').select('id').executeTakeFirst(), undefined, 'nothing is made before the owner check')
  const channel = await asks.get({ actor: bob, id: idIn(await asks.create({ botId: asker.id, kind: 'add_channel', input: { kind: 'telegram', agent: 'CI Fixer', botToken: '123456789:AAEabcdefghijklmnopqrstuvwxyz012345' }, description: 'Reach CI Fixer on Telegram', origin: app })) })
  assert.deepEqual([channel.title, channel.anyone], ['Add Telegram for CI Fixer', true])
  const own = await asks.get({ actor: mo, id: idIn(await asks.create({ botId: asker.id, kind: 'add_connection', input: { kind: 'postgres' }, description: 'I need the database', origin: app })) })
  assert.equal(own.anyone, false)
  await assert.rejects(asks.approve({ actor: bob, id: own.id }), { status: 403 })
})
