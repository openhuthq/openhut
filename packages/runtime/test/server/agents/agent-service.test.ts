import { test } from 'node:test'
import assert from 'node:assert/strict'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { agentToken, seal } from '../../../src/server/platform/secrets.ts'
import { agentService } from '../../../src/server/agents/agent-service.ts'
import { recordsService } from '../../../src/server/platform/records.ts'
import { runSet } from '../../../src/server/agents/run-set.ts'
import { HttpError } from '../../../src/server/platform/http-error.ts'
import { settings } from '../../../src/server/platform/settings.ts'
import { fakeAgentd, HOME, refresh, signIn } from './signed-in.ts'
import { setTimeout as wait } from 'node:timers/promises'
import { emit } from '../../../src/server/platform/events.ts'
import { sleep } from '../../../src/server/computers/sleep.ts'
import { HERE } from '../../../src/server/team/home.ts'

const agentd = fakeAgentd()
await migrate()
await db.insertInto('person').values({ id: 'usr_tokenown', email: 'tokenowner@example.com', role: 'owner', removed_at: null }).execute()
await db.insertInto('agent').values({ id: 'ag_tokentst', name: 'Dev', owner_id: 'usr_tokenown', instructions: '# Dev', model: 'claude:sonnet', net: 7, channel_key: seal('k'.repeat(32)) }).execute()
await db.insertInto('channel').values({ id: 'ch_tokentst', agent_id: 'ag_tokentst', kind: 'telegram', status: 'connected', account: '@dev_bot', owner_address: '15550001111', open: false, allowed: '', secrets: seal(JSON.stringify({ botToken: '123:abc' })) }).execute()
const { fake, device } = signIn({ email: 'tokenowner@example.com' })
runSet.watch()
await refresh()
const token = agentToken({ id: 'ag_tokentst', epoch: 0 })

test('an agent\'s own token is the whole check, from any address; a forged one is refused', async () => {
  assert.equal((await agentService.byToken({ token }))?.id, 'ag_tokentst')
  const forged = `${token.slice(0, -1)}${token.endsWith('0') ? '1' : '0'}`
  assert.equal(await agentService.byToken({ token: forged }), undefined)
  assert.equal(await agentService.byToken({ token: `ag_missing0.${token.split('.')[1]}` }), undefined)
})

test('revoking an agent\'s token refuses the old one at once; the new one works', async () => {
  const actor = { id: 'usr_tokenown', email: 'tokenowner@example.com', role: 'owner' as const }
  await agentService.revokeToken({ actor, id: 'ag_tokentst' })
  assert.equal(await agentService.byToken({ token }), undefined)
  assert.equal((await agentService.byToken({ token: agentToken({ id: 'ag_tokentst', epoch: 1 }) }))?.id, 'ag_tokentst')
})

test('renaming an agent drops hidden characters, keeps any letters and parentheses, and refuses a name without letters or digits', async () => {
  const actor = { id: 'usr_tokenown', email: 'tokenowner@example.com', role: 'owner' as const }
  assert.equal((await agentService.update({ actor, id: 'ag_tokentst', patch: { name: '  Sales\u200b bot\n ' } })).name, 'Sales bot')
  assert.equal((await agentService.update({ actor, id: 'ag_tokentst', patch: { name: 'الناظر' } })).name, 'الناظر')
  await assert.rejects(agentService.update({ actor, id: 'ag_tokentst', patch: { name: '<>' } }), { status: 400 })
  assert.equal((await agentService.update({ actor, id: 'ag_tokentst', patch: { name: 'El Nazer (DB)' } })).name, 'El Nazer (DB)')
})

test('renaming an agent with starter instructions renames them too; written instructions stay as they are', async () => {
  const made = await agentService.create({ actor: owner, name: 'Maple' })
  await agentService.update({ actor: owner, id: made.id, patch: { name: 'Birch' } })
  assert.equal((await db.selectFrom('agent').select('instructions').where('id', '=', made.id).executeTakeFirstOrThrow()).instructions, '# Birch\n\nYou are Birch. Answer briefly.')
  await agentService.update({ actor: owner, id: made.id, patch: { instructions: 'You are Birch, our DBA.' } })
  await agentService.update({ actor: owner, id: made.id, patch: { name: 'Cedar' } })
  assert.equal((await db.selectFrom('agent').select('instructions').where('id', '=', made.id).executeTakeFirstOrThrow()).instructions, 'You are Birch, our DBA.')
})

test('an agent carries its model’s display name from this computer’s catalogue, so teammates see Sonnet 5.5, not sonnet', async () => {
  const actor = { id: 'usr_tokenown', email: 'tokenowner@example.com', role: 'owner' as const }
  const agent = await agentService.get({ actor, id: 'ag_tokentst' })
  assert.equal(agent.model, 'claude:sonnet')
  assert.equal(agent.modelName, 'Sonnet 5.5')
})

test('an agent keeps the face it was given, so every device shows the same one', async () => {
  const actor = { id: 'usr_tokenown', email: 'tokenowner@example.com', role: 'owner' as const }
  assert.equal((await agentService.get({ actor, id: 'ag_tokentst' })).face, null)
  const face = JSON.stringify({ seed: 'face_1', body: 2 })
  assert.equal((await agentService.update({ actor, id: 'ag_tokentst', patch: { face } })).face, face)
  assert.equal((await agentService.get({ actor, id: 'ag_tokentst' })).face, face)
})

test('model choices: only a connected, switched-on model is accepted', async () => {
  const actor = { id: 'usr_tokenown', email: 'tokenowner@example.com', role: 'owner' as const }
  const model = (id: string, on: boolean) => ({ id, name: id, on, tier: 'big' as const, note: null, contextLength: null, inputPrice: null, outputPrice: null })
  await settings.setProviderKey('openai', 'sk-test-key-for-choices')
  await settings.setCatalog('openai', { at: new Date().toISOString(), models: [model('gpt-5.5', true), model('gpt-5.5-mini', true), model('o5', false)] })
  const id = 'ag_tokentst'
  await assert.rejects(agentService.update({ actor, id, patch: { model: 'compatible:grok-5' } }), { status: 409, param: 'model', message: /isn't connected on this computer/ })
  await assert.rejects(agentService.update({ actor, id, patch: { model: 'openai:o5' } }), { status: 409, message: /switched off/ })
  const picked = await agentService.update({ actor, id, patch: { model: 'openai:gpt-5.5' } })
  assert.equal(picked.model, 'openai:gpt-5.5')
})

test('a computer without agent-browser refuses the browser switch before changing anything', async () => {
  const actor = { id: 'usr_tokenown', email: 'tokenowner@example.com', role: 'owner' as const }
  await assert.rejects(agentService.update({ actor, id: 'ag_tokentst', patch: { browser: true } }), { status: 409, param: 'browser' })
  assert.equal((await db.selectFrom('agent').select('web_browser').where('id', '=', 'ag_tokentst').executeTakeFirstOrThrow()).web_browser, false)
})

const owner = { id: 'usr_tokenown', email: 'tokenowner@example.com', role: 'owner' as const }
const mate = { id: 'usr_teammate', email: 'teammate@example.com', role: 'member' as const }

test('a new agent is two records, runs here, and only its owner changes it, even shared: a teammate chats', async () => {
  const made = await agentService.create({ actor: owner, name: 'Juniper' })
  assert.deepEqual([made.runsHere, made.owner, made.shared], [true, 'tokenowner@example.com', false])
  assert.ok(await db.selectFrom('agent').select('id').where('id', '=', made.id).executeTakeFirst())
  await assert.rejects(agentService.update({ actor: mate, id: made.id, patch: { model: 'claude:opus' } }), { status: 403 })
  await assert.rejects(agentService.update({ actor: owner, id: made.id, patch: { runsOn: 'dev_mate' } }), { status: 400, param: 'runsOn' })
  await agentService.update({ actor: owner, id: made.id, patch: { shared: true } })
  await assert.rejects(agentService.update({ actor: mate, id: made.id, patch: { name: 'June' } }), { status: 403 })
  assert.equal((await agentService.update({ actor: owner, id: made.id, patch: { name: 'June' } })).name, 'June')
  await assert.rejects(agentService.createGrant({ actor: mate, agentId: made.id, connectionId: 'cn_none' }), { status: 403 })
})

test('a new agent can be shared with the team as it is made', async () => {
  const made = await agentService.create({ actor: owner, name: 'Pepper', shared: true })
  assert.equal(made.shared, true)
  assert.equal((await agentService.update({ actor: mate, id: made.id, patch: { name: 'Pep' } }).catch((error: { status: number }) => error.status)), 403)
})

test('a new agent has Browser on when this computer can run one', async () => {
  agentd.features.browser = true
  assert.equal((await agentService.create({ actor: owner, name: 'Scout' })).browser, true)
  agentd.features.browser = false
})

test('a deleted agent leaves this computer and its records', async () => {
  const made = await agentService.create({ actor: owner, name: 'Brief' })
  await agentService.delete({ actor: owner, id: made.id })
  assert.equal(await db.selectFrom('agent').select('id').where('id', '=', made.id).executeTakeFirst(), undefined)
  assert.equal((await recordsService.get({ collection: 'agent', workspace: HOME, id: made.id }))?.deleted, true)
})

test('an agent this computer couldn\'t set up says so as its health, with the reason, until a later try works', async () => {
  const made = await agentService.create({ actor: owner, name: 'Netless' })
  await agentService.update({ actor: owner, id: made.id, patch: { wanted: 'running' } })
  agentd.failing.add(made.id)
  await assert.rejects(agentService.reapply({ id: made.id }))
  const failed = await agentService.get({ actor: owner, id: made.id })
  assert.equal(failed.health, 'setup_failed')
  assert.match(failed.healthDetail, /Pool overlaps/)
  assert.equal((await agentService.statuses({ workspace: HOME }))[made.id]?.health, 'not_answering')
  agentd.failing.delete(made.id)
  await agentService.reapply({ id: made.id })
  assert.notEqual((await agentService.get({ actor: owner, id: made.id })).health, 'setup_failed')
})

test('on boot, a sandbox left by an earlier install for an agent this computer doesn’t run is removed', async () => {
  agentd.applied.set('ag_stray0001', false)
  await agentService.boot()
  assert.equal(agentd.applied.has('ag_stray0001'), false)
  assert.equal(agentd.applied.has('ag_tokentst'), true)
})

test('an agent\'s one-line job is its own field, featured and harness are stored and projected', async () => {
  const owner = { id: 'usr_tokenown', email: 'tokenowner@example.com', role: 'owner' as const }
  const made = await agentService.create({ actor: owner, name: 'Fixer', instructions: '# Fixer\nFixes red CI on main.', harness: 'claude-code' })
  assert.deepEqual([made.summary, made.featured, made.profile, made.harness], ['', false, null, 'claude-code'], 'no job until someone writes one')
  const changed = await agentService.update({ actor: owner, id: made.id, patch: { summary: '  Keeps   main green. ', featured: true, instructions: '# Fixer\nSomething else.' } })
  assert.deepEqual([changed.summary, changed.featured], ['Keeps main green.', true], 'editing the instructions no longer changes the job')
  assert.deepEqual(await db.selectFrom('agent').select(['summary', 'featured', 'harness']).where('id', '=', made.id).executeTakeFirstOrThrow(), { summary: 'Keeps main green.', featured: true, harness: 'claude-code' })
  assert.equal((await agentService.update({ actor: owner, id: made.id, patch: { harness: 'hermes' } })).harness, 'hermes')
})

test('a summary never breaks a record: long ones are clamped, and the copies 0.6.886 made at boot are cleared while written ones stay', async () => {
  const { seed } = await import('../../../src/server/agents/seed.ts')
  const owner = { id: 'usr_tokenown', email: 'tokenowner@example.com', role: 'owner' as const }
  const long = `You are DB Keeper. ${'You own the database, its migrations and its backups. '.repeat(4)}`.trim()
  assert.ok(long.length > 200)
  const keeper = await agentService.create({ actor: owner, name: 'DB Keeper', instructions: `# DB Keeper\n${long}\nMore.` })
  const written = await agentService.create({ actor: owner, name: 'Writer', instructions: '# Writer\nWrites the changelog.', summary: 'Writes the changelog every Friday.' })
  const copied = await agentService.create({ actor: owner, name: 'Copied', instructions: '# Copied\nAnswers   support tickets.' })
  const put = async (id: string, summary: string) => {
    const held = await recordsService.get({ collection: 'agent', workspace: HOME, id })
    await recordsService.put({ collection: 'agent', id, workspace: HOME, parent: held?.parent, personal: !!held?.personal, value: { ...(held?.value as object), summary } })
  }
  await put(keeper.id, long)
  await put(copied.id, 'Answers support tickets.')
  const listed = new Map((await agentService.list({ actor: owner })).map((agent) => [agent.id, agent]))
  assert.equal(listed.get(keeper.id)?.summary.length, 200, 'a 230-character summary from 0.6.886 still parses, clamped')
  await seed.upgrade()
  const after = new Map((await agentService.list({ actor: owner })).map((agent) => [agent.id, agent.summary]))
  assert.deepEqual([after.get(keeper.id), after.get(copied.id), after.get(written.id)], ['', '', 'Writes the changelog every Friday.'])
  assert.equal((await db.selectFrom('agent').select('summary').where('id', '=', keeper.id).executeTakeFirstOrThrow()).summary, '')
})

test('a Chief of Staff still wearing any earlier seed face (full body, round head, bust) gets the current one at boot; a face someone changed stays', async () => {
  const { seed } = await import('../../../src/server/agents/seed.ts')
  const { EGGHEAD } = await import('@openhut/common/agents/profiles.ts')
  const { readFileSync } = await import('node:fs')
  const old = readFileSync(new URL('./fixtures/old-egghead-face.txt', import.meta.url), 'utf8')
  const owner = { id: 'usr_tokenown', email: 'tokenowner@example.com', role: 'owner' as const }
  const head = readFileSync(new URL('./fixtures/head-egghead-face.txt', import.meta.url), 'utf8')
  const seeded = await agentService.create({ actor: owner, name: 'Egg One', face: old, summary: 'Chief of staff.' })
  const rounded = await agentService.create({ actor: owner, name: 'Egg Three', face: head })
  const bust = await agentService.create({ actor: owner, name: 'Egg Four', face: readFileSync(new URL('./fixtures/bust-egghead-face.txt', import.meta.url), 'utf8') })
  const changed = await agentService.create({ actor: owner, name: 'Egg Two', face: 'data:image/png;base64,iVBORw0KGgo=' })
  await seed.upgrade()
  const faces = new Map((await agentService.list({ actor: owner })).map((agent) => [agent.id, agent]))
  assert.equal(faces.get(seeded.id)?.face, EGGHEAD.face)
  assert.equal(faces.get(rounded.id)?.face, EGGHEAD.face)
  assert.equal(faces.get(bust.id)?.face, EGGHEAD.face)
  assert.match(EGGHEAD.face, /"hat":"crown"/, 'the default is a regular creature look')
  assert.equal(faces.get(seeded.id)?.summary, 'Chief of staff.', 'a written summary stays')
  assert.equal(faces.get(changed.id)?.face, 'data:image/png;base64,iVBORw0KGgo=')
  assert.ok(EGGHEAD.face.length < 60_000)
})

test('an agent carries its Discord bot\'s user id once Discord is connected, else null', async () => {
  const owner = { id: 'usr_tokenown', email: 'tokenowner@example.com', role: 'owner' as const }
  const made = await agentService.create({ actor: owner, name: 'Bot Haver' })
  assert.equal(made.discordUserId, null)
  await db.insertInto('channel').values({ id: 'ch_botuser1', agent_id: made.id, kind: 'discord', status: 'connected', account: '@haver', owner_address: '', open: false, allowed: '1', secrets: seal(JSON.stringify({ botToken: `${Buffer.from('700000000000000123').toString('base64')}.x.y` })) }).execute()
  assert.equal((await agentService.get({ actor: owner, id: made.id })).discordUserId, '700000000000000123')
})

test('the agents API carries about: the written job, else the first sentence of the instructions without "You are <name>"', async () => {
  const owner = { id: 'usr_tokenown', email: 'tokenowner@example.com', role: 'owner' as const }
  const plain = await agentService.create({ actor: owner, name: 'Keeper', instructions: '# Keeper\n\nYou are Keeper. You own the database and its backups. Be brief.' })
  assert.deepEqual([plain.summary, plain.about], ['', 'You own the database and its backups.'])
  const written = await agentService.update({ actor: owner, id: plain.id, patch: { summary: 'Keeps the database healthy.' } })
  assert.equal(written.about, 'Keeps the database healthy.')
})

test('an agent made while its computer still loads the agent image waits for it, then starts, and a message waits instead of failing', async () => {
  const actor = { id: 'usr_tokenown', email: 'tokenowner@example.com', role: 'owner' as const }
  agentd.image.ready = false
  emit({ name: 'computer.online', target: { type: 'computer', id: HERE } })
  const made = await agentService.create({ actor, name: 'Early', early: true })
  const woke = sleep.awake(made.id)
  await wait(1_500)
  assert.equal(agentd.applied.has(made.id), false)
  agentd.image.ready = true
  await woke
  assert.equal(agentd.applied.get(made.id), true)
})
