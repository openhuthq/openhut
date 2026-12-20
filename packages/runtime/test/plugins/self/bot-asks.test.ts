import { test } from 'node:test'
import assert from 'node:assert/strict'
import { asks } from '../../../src/core/asks.ts'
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
  { id: 'usr_aaoutsd', email: 'out@example.com', name: 'Out', role: 'member', removed_at: null },
])
signIn()
await refresh()
const mo = { id: 'usr_aamoooo', email: 'mo@example.com', role: 'member' as const }
const bob = { id: 'usr_aabobbb', email: 'bob@example.com', role: 'member' as const }
const out = { id: 'usr_aaoutsd', email: 'out@example.com', role: 'member' as const }
const { told, settled } = appWakes()
const asker = await botService.create({ actor: mo, name: 'Egghead', shared: true, people: ['bob@example.com'] })
const ci = await botService.create({ actor: mo, name: 'CI Fixer', instructions: '# CI Fixer\n\nFix CI.', shared: true })
await refresh()
const app = { platform: 'api_server', chat_id: 'openhut-aasession' }
const idIn = (text: string) => /ask_[a-z0-9]+/.exec(text)?.[0] ?? ''
const instructionsOf = async (id: string) => (await botService.find({ id })).value.instructions

test('update_bot waits for a person: nothing changes until then, a member who doesn\'t own the target gets a clear error, its owner applies it', async () => {
  const asked = await asks.create({ botId: asker.id, kind: 'update_bot', input: { agent: 'ci fixer', instructions: '# CI Fixer\n\nFix CI fast.' }, description: 'Make CI Fixer faster', origin: app })
  assert.match(asked, /Change CI Fixer's instructions\. Nothing has changed yet\..*waits for their approval/)
  const id = idIn(asked)
  assert.equal(await instructionsOf(ci.id), '# CI Fixer\n\nFix CI.', 'asking changes nothing')
  assert.equal((await asks.get({ actor: bob, id })).anyone, true)
  await assert.rejects(asks.approve({ actor: out, id }), { status: 403 })
  await assert.rejects(asks.approve({ actor: bob, id }), /Only mo@example\.com or an admin can change CI Fixer\./)
  assert.equal((await asks.get({ actor: mo, id })).status, 'open', 'a failed approval leaves the ask open')
  assert.equal(await instructionsOf(ci.id), '# CI Fixer\n\nFix CI.')
  const done = await asks.approve({ actor: mo, id })
  assert.deepEqual([done.status, done.title], ['done', 'Changed CI Fixer\'s instructions'])
  assert.equal(await instructionsOf(ci.id), '# CI Fixer\n\nFix CI fast.')
  await settled()
  assert.match(told.at(-1)?.text ?? '', /Approved and done: Changed CI Fixer's instructions\. CI Fixer has the change now\./)
})

test('update_bot refuses a bot that isn\'t on the team, and the asking bot itself', async () => {
  await assert.rejects(asks.create({ botId: asker.id, kind: 'update_bot', input: { agent: 'Nobody', name: 'X' }, description: 'Rename it', origin: app }), /No bot on your team is called Nobody/)
  await assert.rejects(asks.create({ botId: asker.id, kind: 'update_bot', input: { agent: 'Egghead', name: 'X' }, description: 'Rename it', origin: app }), /use self to change yourself/)
  await assert.rejects(asks.create({ botId: asker.id, kind: 'update_bot', input: { agent: 'CI Fixer' }, description: 'Rename it', origin: app }), /Send a new name/)
})

test('create_bot makes the person who approves it the owner, with the job and instructions, and it wakes on its first message', async () => {
  const id = idIn(await asks.create({ botId: asker.id, kind: 'create_bot', input: { name: 'Release Notes', summary: 'Writes the release notes.', instructions: '# Release Notes\n\nWrite them.' }, description: 'Someone to write release notes', origin: app }))
  assert.equal((await db.selectFrom('agent').select('id').where('name', '=', 'Release Notes').execute()).length, 0, 'nothing exists before approval')
  const done = await asks.approve({ actor: bob, id, answer: { name: 'Release Notes', summary: 'Writes the weekly release notes.', instructions: '# Release Notes\n\nWrite them.' } })
  assert.deepEqual([done.status, done.title], ['done', 'Created Release Notes'])
  const made = await botService.find({ id: `ag_${id.replace(/^ask_/, '')}` })
  assert.deepEqual([made.owner, made.value.name, made.value.summary], ['bob@example.com', 'Release Notes', 'Writes the weekly release notes.'])
})

test('connect_app and the channel asks take another bot: anyone who uses the asker may answer, and the target\'s owner check decides', async () => {
  const connect = await asks.get({ actor: bob, id: idIn(await asks.create({ botId: asker.id, kind: 'connect_app', input: { app: 'postgres', agent: 'CI Fixer' }, description: 'CI Fixer needs the database', origin: app })) })
  assert.deepEqual([connect.title, connect.anyone], ['Connect Postgres for CI Fixer', true])
  await assert.rejects(asks.approve({ actor: bob, id: connect.id, answer: { fields: { dsn: 'postgres://x@y/z' } } }), /Only mo@example\.com or an admin/)
  assert.equal(await db.selectFrom('connection').select('id').executeTakeFirst(), undefined, 'nothing is made before the owner check')
  const channel = await asks.get({ actor: bob, id: idIn(await asks.create({ botId: asker.id, kind: 'add_channel', input: { kind: 'telegram', agent: 'CI Fixer', botToken: '123456789:AAEabcdefghijklmnopqrstuvwxyz012345' }, description: 'Reach CI Fixer on Telegram', origin: app })) })
  assert.deepEqual([channel.title, channel.anyone], ['Add Telegram for CI Fixer', true])
  const own = await asks.get({ actor: mo, id: idIn(await asks.create({ botId: asker.id, kind: 'connect_app', input: { app: 'postgres' }, description: 'I need the database', origin: app })) })
  assert.equal(own.anyone, false)
  await assert.rejects(asks.approve({ actor: bob, id: own.id }), { status: 403 })
})

test('asks from before the rename, called or stored as update_agent or create_agent, still resolve and apply', async () => {
  const called = idIn(await asks.create({ botId: asker.id, kind: 'update_agent', input: { agent: 'CI Fixer', instructions: '# CI Fixer\n\nOld kind.' }, description: 'Old kind name', origin: app }))
  assert.equal((await asks.approve({ actor: mo, id: called })).status, 'done')
  assert.equal(await instructionsOf(ci.id), '# CI Fixer\n\nOld kind.')
  const input = { name: 'Old Notes', summary: 'Kept from before.', instructions: '# Old Notes' }
  const stored = idIn(await asks.create({ botId: asker.id, kind: 'create_bot', input, description: 'Someone from before', origin: app }))
  await db.updateTable('ask').set({ kind: 'create_agent' }).where('id', '=', stored).execute()
  assert.equal((await asks.get({ actor: bob, id: stored })).kind, 'create_agent')
  const done = await asks.approve({ actor: bob, id: stored, answer: input })
  assert.deepEqual([done.status, done.title], ['done', 'Created Old Notes'])
})
