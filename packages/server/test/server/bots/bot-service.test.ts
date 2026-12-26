import { test } from 'node:test'
import assert from 'node:assert/strict'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { gatewayToken, seal } from '../../../src/server/platform/secrets.ts'
import { botService } from '../../../src/server/bots/bot-service.ts'
import { settings } from '../../../src/server/platform/settings.ts'
import { fakeAgentd, refresh, signIn } from './signed-in.ts'
import { addPeople } from '../people.ts'

const agentd = fakeAgentd()
await migrate()
await addPeople({ id: 'usr_tokenown', email: 'tokenowner@example.com', role: 'owner', removed_at: null })
await db.insertInto('agent').values({ id: 'ag_tokentst', name: 'Dev', owner_id: 'usr_tokenown', instructions: '# Dev', model: 'claude:sonnet', net: 7, channel_key: seal('k'.repeat(32)) }).execute()
await db.insertInto('channel').values({ id: 'ch_tokentst', agent_id: 'ag_tokentst', kind: 'telegram', status: 'connected', account: '@dev_bot', owner_address: '15550001111', open: false, allowed: '', secrets: seal(JSON.stringify({ botToken: '123:abc' })) }).execute()
signIn({ email: 'tokenowner@example.com' })
await refresh()
const token = gatewayToken({ id: 'ag_tokentst', epoch: 0 })

test('a bot\'s own token is the whole check, from any address; a forged one is refused', async () => {
  assert.equal((await botService.byToken({ token }))?.id, 'ag_tokentst')
  const forged = `${token.slice(0, -1)}${token.endsWith('0') ? '1' : '0'}`
  assert.equal(await botService.byToken({ token: forged }), undefined)
  assert.equal(await botService.byToken({ token: `ag_missing0.${token.split('.')[1]}` }), undefined)
})

test('revoking a bot\'s token refuses the old one at once; the new one works', async () => {
  const actor = { id: 'usr_tokenown', email: 'tokenowner@example.com', role: 'owner' as const }
  await botService.revokeToken({ actor, id: 'ag_tokentst' })
  assert.equal(await botService.byToken({ token }), undefined)
  assert.equal((await botService.byToken({ token: gatewayToken({ id: 'ag_tokentst', epoch: 1 }) }))?.id, 'ag_tokentst')
})

test('renaming a bot drops hidden characters, keeps any letters and parentheses, and refuses a name without letters or digits', async () => {
  const actor = { id: 'usr_tokenown', email: 'tokenowner@example.com', role: 'owner' as const }
  assert.equal((await botService.update({ actor, id: 'ag_tokentst', patch: { name: '  Sales\u200b bot\n ' } })).name, 'Sales bot')
  assert.equal((await botService.update({ actor, id: 'ag_tokentst', patch: { name: 'الناظر' } })).name, 'الناظر')
  await assert.rejects(botService.update({ actor, id: 'ag_tokentst', patch: { name: '<>' } }), { status: 400 })
  assert.equal((await botService.update({ actor, id: 'ag_tokentst', patch: { name: 'El Nazer (DB)' } })).name, 'El Nazer (DB)')
})

test('renaming a bot with starter instructions renames them too; written instructions stay as they are', async () => {
  const made = await botService.create({ actor: owner, name: 'Maple' })
  await botService.update({ actor: owner, id: made.id, patch: { name: 'Birch' } })
  assert.equal((await db.selectFrom('agent').select('instructions').where('id', '=', made.id).executeTakeFirstOrThrow()).instructions, '# Birch\n\nYou are Birch. Answer briefly.')
  await botService.update({ actor: owner, id: made.id, patch: { instructions: 'You are Birch, our DBA.' } })
  await botService.update({ actor: owner, id: made.id, patch: { name: 'Cedar' } })
  assert.equal((await db.selectFrom('agent').select('instructions').where('id', '=', made.id).executeTakeFirstOrThrow()).instructions, 'You are Birch, our DBA.')
})

test('a bot carries its model’s display name from this computer’s catalogue, so teammates see Sonnet 5.5, not sonnet', async () => {
  const actor = { id: 'usr_tokenown', email: 'tokenowner@example.com', role: 'owner' as const }
  const bot = await botService.get({ actor, id: 'ag_tokentst' })
  assert.equal(bot.model, 'claude:sonnet')
  assert.equal(bot.modelName, 'Sonnet 5.5')
})

test('a bot keeps the face it was given, so every device shows the same one', async () => {
  const actor = { id: 'usr_tokenown', email: 'tokenowner@example.com', role: 'owner' as const }
  assert.equal((await botService.get({ actor, id: 'ag_tokentst' })).face, null)
  const face = JSON.stringify({ seed: 'face_1', body: 2 })
  assert.equal((await botService.update({ actor, id: 'ag_tokentst', patch: { face } })).face, face)
  assert.equal((await botService.get({ actor, id: 'ag_tokentst' })).face, face)
})

test('model choices: only a connected, switched-on model is accepted', async () => {
  const actor = { id: 'usr_tokenown', email: 'tokenowner@example.com', role: 'owner' as const }
  const model = (id: string, on: boolean) => ({ id, name: id, on, tier: 'big' as const, note: null, contextLength: null, inputPrice: null, outputPrice: null })
  await settings.setProviderKey('openai', 'sk-test-key-for-choices')
  await settings.setCatalog('openai', { at: new Date().toISOString(), models: [model('gpt-5.5', true), model('gpt-5.5-mini', true), model('o5', false)] })
  const id = 'ag_tokentst'
  await assert.rejects(botService.update({ actor, id, patch: { model: 'compatible:grok-5' } }), { status: 409, param: 'model', message: /isn't connected on this computer/ })
  await assert.rejects(botService.update({ actor, id, patch: { model: 'openai:o5' } }), { status: 409, message: /switched off/ })
  const picked = await botService.update({ actor, id, patch: { model: 'openai:gpt-5.5' } })
  assert.equal(picked.model, 'openai:gpt-5.5')
})

test('a computer without agent-browser refuses the browser switch before changing anything', async () => {
  const actor = { id: 'usr_tokenown', email: 'tokenowner@example.com', role: 'owner' as const }
  await assert.rejects(botService.update({ actor, id: 'ag_tokentst', patch: { browser: true } }), { status: 409, param: 'browser' })
  assert.equal((await db.selectFrom('agent').select('web_browser').where('id', '=', 'ag_tokentst').executeTakeFirstOrThrow()).web_browser, false)
})

const owner = { id: 'usr_tokenown', email: 'tokenowner@example.com', role: 'owner' as const }
const mate = { id: 'usr_teammate', email: 'teammate@example.com', role: 'member' as const }

test('a new bot is two records, and only its owner changes it, even shared: a teammate chats', async () => {
  const made = await botService.create({ actor: owner, name: 'Juniper' })
  assert.deepEqual([made.owner, made.shared], ['tokenowner@example.com', false])
  assert.ok(await db.selectFrom('agent').select('id').where('id', '=', made.id).executeTakeFirst())
  await assert.rejects(botService.update({ actor: mate, id: made.id, patch: { model: 'claude:opus' } }), { status: 403 })
  await botService.update({ actor: owner, id: made.id, patch: { shared: true } })
  await assert.rejects(botService.update({ actor: mate, id: made.id, patch: { name: 'June' } }), { status: 403 })
  assert.equal((await botService.update({ actor: owner, id: made.id, patch: { name: 'June' } })).name, 'June')
  await assert.rejects(botService.createGrant({ actor: mate, agentId: made.id, connectionId: 'cn_none' }), { status: 403 })
})

test('a new bot can be shared with the team as it is made', async () => {
  const made = await botService.create({ actor: owner, name: 'Pepper', shared: true })
  assert.equal(made.shared, true)
  assert.equal((await botService.update({ actor: mate, id: made.id, patch: { name: 'Pep' } }).catch((error: { status: number }) => error.status)), 403)
})

test('a new bot has Browser on when this computer can run one', async () => {
  const { createMemoryBrowsers, setBrowsers } = await import('../../../src/plugins/computer/browsers.ts')
  setBrowsers(createMemoryBrowsers())
  try {
    assert.equal((await botService.create({ actor: owner, name: 'Scout' })).browser, true)
  } finally {
    setBrowsers({ available: () => false, open: async () => { throw new Error('off') }, liveUrl: ({ session }) => session.liveUrl, close: async () => ({ seconds: 0, usd: 0 }) })
  }
})

test('a deleted bot leaves this computer', async () => {
  const made = await botService.create({ actor: owner, name: 'Brief' })
  await botService.delete({ actor: owner, id: made.id })
  assert.equal(await db.selectFrom('agent').select('id').where('id', '=', made.id).executeTakeFirst(), undefined)
})

test('a bot this computer couldn\'t set up says so as its health, with the reason, until a later try works', async () => {
  const made = await botService.create({ actor: owner, name: 'Netless' })
  await botService.update({ actor: owner, id: made.id, patch: { wanted: 'running' } })
  agentd.failing.add(made.id)
  await assert.rejects(botService.reapply({ id: made.id }))
  const failed = await botService.get({ actor: owner, id: made.id })
  assert.equal(failed.health, 'setup_failed')
  assert.match(failed.healthDetail, /Pool overlaps/)
  assert.equal((await botService.statuses())[made.id]?.health, 'not_answering')
  agentd.failing.delete(made.id)
  await botService.reapply({ id: made.id })
  assert.notEqual((await botService.get({ actor: owner, id: made.id })).health, 'setup_failed')
})

test('on boot, a sandbox left by an earlier install for a bot this computer doesn’t run is removed', async () => {
  agentd.applied.set('ag_stray0001', false)
  await botService.boot()
  assert.equal(agentd.applied.has('ag_stray0001'), false)
  assert.equal(agentd.applied.has('ag_tokentst'), true)
})

test('a bot\'s one-line job is its own field, and featured is stored and projected', async () => {
  const owner = { id: 'usr_tokenown', email: 'tokenowner@example.com', role: 'owner' as const }
  const made = await botService.create({ actor: owner, name: 'Fixer', instructions: '# Fixer\nFixes red CI on main.' })
  assert.deepEqual([made.summary, made.featured], ['', false], 'no job until someone writes one')
  const changed = await botService.update({ actor: owner, id: made.id, patch: { summary: '  Keeps   main green. ', featured: true, instructions: '# Fixer\nSomething else.' } })
  assert.deepEqual([changed.summary, changed.featured], ['Keeps main green.', true], 'editing the instructions no longer changes the job')
  assert.deepEqual(await db.selectFrom('agent').select(['summary', 'featured']).where('id', '=', made.id).executeTakeFirstOrThrow(), { summary: 'Keeps main green.', featured: true })
})

test('a bot carries its Discord bot\'s user id once Discord is connected, else null', async () => {
  const owner = { id: 'usr_tokenown', email: 'tokenowner@example.com', role: 'owner' as const }
  const made = await botService.create({ actor: owner, name: 'Bot Haver' })
  assert.equal(made.discordUserId, null)
  await db.insertInto('channel').values({ id: 'ch_botuser1', agent_id: made.id, kind: 'discord', status: 'connected', account: '@haver', owner_address: '', open: false, allowed: '1', secrets: seal(JSON.stringify({ botToken: `${Buffer.from('700000000000000123').toString('base64')}.x.y` })) }).execute()
  assert.equal((await botService.get({ actor: owner, id: made.id })).discordUserId, '700000000000000123')
})

test('the bots API carries about: the written job, else the first sentence of the instructions without "You are <name>"', async () => {
  const owner = { id: 'usr_tokenown', email: 'tokenowner@example.com', role: 'owner' as const }
  const plain = await botService.create({ actor: owner, name: 'Keeper', instructions: '# Keeper\n\nYou are Keeper. You own the database and its backups. Be brief.' })
  assert.deepEqual([plain.summary, plain.about], ['', 'You own the database and its backups.'])
  const written = await botService.update({ actor: owner, id: plain.id, patch: { summary: 'Keeps the database healthy.' } })
  assert.equal(written.about, 'Keeps the database healthy.')
})

