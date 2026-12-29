import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { agentd } from '../../../src/computers/runtime.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { refresh, signIn } from '../../server/bots/signed-in.ts'
import { LEARNED_LIMIT, skillService } from '../../../src/plugins/skills/skill-service.ts'
import { listen } from '../../../src/server/platform/events.ts'
import { addPeople } from '../../server/people.ts'

await migrate()
await addPeople([
  { id: 'usr_skillown', email: 'skillowner@example.com', role: 'admin', removed_at: null },
  { id: 'usr_skillmem', email: 'skillmember@example.com', role: 'member', removed_at: null },
])
await db.insertInto('agent').values({ id: 'ag_skilltst', name: 'Dev', owner_id: 'usr_skillown', instructions: '# Dev', model: 'claude:sonnet', net: 9, channel_key: seal('k'.repeat(32)), shared: true }).execute()
await db.insertInto('agent').values({ id: 'ag_skillprv', name: 'Private', owner_id: 'usr_skillown', instructions: '# Private', model: 'claude:sonnet', net: 10, channel_key: seal('k'.repeat(32)) }).execute()
const owner = { id: 'usr_skillown', email: 'skillowner@example.com', role: 'admin' as const }
const member = { id: 'usr_skillmem', email: 'skillmember@example.com', role: 'member' as const }
const files: Record<string, string> = {
  'research/arxiv': '---\nname: arxiv\ndescription: "Search arXiv."\n---\nBody\n',
  'late-invoices': '---\ndescription: Chase late invoices.\n---\nSteps\n',
}
mock.method(agentd, 'ps', async () => ({ states: {} }))
mock.method(agentd, 'apply', async ({ id }: { id: string }) => ({ applied: id, change: 'none' as const }))
const asked = mock.method(agentd, 'skills', async () => ({ skills: Object.entries(files).map(([path, head]) => ({ path, head })), bundled: 'arxiv:abc\n' }))
const skillOf = (path: string) => path.slice('skills/'.length, -'/SKILL.md'.length)
mock.method(agentd, 'read', async ({ path }: { path: string }) => (files[skillOf(path)] === undefined ? null : Buffer.from(files[skillOf(path)])))
let offline = false
const write = mock.method(agentd, 'write', async ({ path, body }: { path: string; body: Buffer | string }) => {
  if (offline) throw new Error('the computer is offline')
  files[skillOf(path)] = String(body)
  return { path }
})

signIn({ email: 'skillowner@example.com' })
await refresh()

test('skills found on the computer reach the list and tell open screens once; learned ones come first, named by the front matter or the folder', async () => {
  const heard: string[] = []
  listen(({ name }) => { heard.push(name) })
  await skillService.sync('ag_skilltst')
  await skillService.sync('ag_skilltst')
  assert.deepEqual(heard.filter((name) => name.startsWith('skill.')), ['skill.updated'])
  const skills = await skillService.list({ actor: member, botId: 'ag_skilltst' })
  assert.deepEqual(skills.map(({ id, name, description, builtIn, body }) => ({ id, name, description, builtIn, body })), [
    { id: 'ag_skilltst~late-invoices', name: 'late-invoices', description: 'Chase late invoices.', builtIn: false, body: null },
    { id: 'ag_skilltst~research~arxiv', name: 'arxiv', description: 'Search arXiv.', builtIn: true, body: null },
  ])
})

test('looking at the skills of a bot whose computer sleeps shows the saved ones and leaves it asleep', async () => {
  const calls = asked.mock.callCount()
  await db.updateTable('agent').set({ awake: false }).where('id', '=', 'ag_skilltst').execute()
  assert.equal((await skillService.list({ actor: member, botId: 'ag_skilltst' })).length, 2)
  assert.equal(asked.mock.callCount(), calls)
  await db.updateTable('agent').set({ awake: true }).where('id', '=', 'ag_skilltst').execute()
  await skillService.list({ actor: member, botId: 'ag_skilltst' })
  assert.equal(asked.mock.callCount(), calls + 1)
})

test('opening a skill returns its text; an unknown or malformed id is a 404', async () => {
  assert.equal((await skillService.get({ actor: member, id: 'ag_skilltst~research~arxiv' })).body, files['research/arxiv'])
  await assert.rejects(skillService.get({ actor: member, id: 'ag_skilltst~nope' }), { status: 404 })
  await assert.rejects(skillService.get({ actor: member, id: 'ag_skilltst~..~..~etc' }), { status: 404 })
})

test('only someone who can change the bot can save a skill', async () => {
  await assert.rejects(skillService.update({ actor: member, id: 'ag_skilltst~late-invoices', patch: { body: 'x' } }), { status: 403 })
  assert.equal(write.mock.callCount(), 0)
  assert.equal((await skillService.update({ actor: owner, id: 'ag_skilltst~late-invoices', patch: { body: 'New steps\n' } })).body, 'New steps\n')
})

test('a learned skill can be deleted by someone who can change the bot; a built-in one never', async () => {
  const remove = mock.method(agentd, 'delete', async ({ paths }: { paths: string[] }) => { for (const path of paths) delete files[path.slice('skills/'.length)]; return { removed: paths } })
  await assert.rejects(skillService.delete({ actor: member, id: 'ag_skilltst~late-invoices' }), { status: 403 })
  await assert.rejects(skillService.delete({ actor: owner, id: 'ag_skilltst~research~arxiv' }), { status: 400 })
  assert.equal(remove.mock.callCount(), 0)
  assert.deepEqual(await skillService.delete({ actor: owner, id: 'ag_skilltst~late-invoices' }), { id: 'ag_skilltst~late-invoices', object: 'skill', deleted: true })
  assert.deepEqual(remove.mock.calls[0].arguments[0], { id: 'ag_skilltst', paths: ['skills/late-invoices'] })
})

test('a skill edited while its bot can\'t be reached is saved, read back, kept through a sync and written once the bot is back', async () => {
  offline = true
  const edited = await skillService.update({ actor: owner, id: 'ag_skilltst~research~arxiv', patch: { body: '---\nname: arxiv\n---\nOffline steps\n' } })
  assert.equal(edited.body, '---\nname: arxiv\n---\nOffline steps\n')
  assert.notEqual(files['research/arxiv'], edited.body)
  await skillService.sync('ag_skilltst')
  assert.equal((await skillService.get({ actor: member, id: 'ag_skilltst~research~arxiv' })).body, edited.body)
  offline = false
  await skillService.push('ag_skilltst')
  assert.equal(files['research/arxiv'], edited.body)
})

test('a sync twice imports each skill once, and writes back a learned one missing on the computer', async () => {
  files['notes/standup'] = '---\nname: standup\n---\nSay what you did\n'
  await skillService.sync('ag_skilltst')
  await skillService.sync('ag_skilltst')
  const rows = await db.selectFrom('agent_skill').select('path').where('agent_id', '=', 'ag_skilltst').execute()
  assert.deepEqual(rows.map((row) => row.path).sort(), ['notes/standup', 'research/arxiv'])
  delete files['notes/standup']
  await skillService.sync('ag_skilltst')
  assert.equal(await skillService.read({ botId: 'ag_skilltst', name: 'standup' }), '---\nname: standup\n---\nSay what you did\n')
  assert.equal(files['notes/standup'], '---\nname: standup\n---\nSay what you did\n')
})

test('someone who can\'t see a bot can\'t list or open its skills', async () => {
  await assert.rejects(skillService.list({ actor: member, botId: 'ag_skillprv' }), { status: 404 })
  await assert.rejects(skillService.get({ actor: member, id: 'ag_skilltst~nope'.replace('skilltst', 'skillprv') }), { status: 404 })
})

test('a bot saves its own skill and reads it back by name or path; another bot can\'t read it', async () => {
  const told: string[] = []
  listen(({ name, target }) => { told.push(`${name} ${target?.id}`) })
  assert.equal(await skillService.learn({ botId: 'ag_skilltst', path: 'ops/deploys', body: '---\nname: deploys\n---\nShip it\n' }), 'ops/deploys')
  assert.deepEqual(told.filter((each) => each.startsWith('skill.')), ['skill.updated ag_skilltst~ops~deploys'], 'an open Skills page shows it at once')
  assert.equal(files['ops/deploys'], '---\nname: deploys\n---\nShip it\n')
  assert.equal(await skillService.read({ botId: 'ag_skilltst', name: 'deploys' }), '---\nname: deploys\n---\nShip it\n')
  assert.equal(await skillService.read({ botId: 'ag_skilltst', name: 'ops/deploys' }), '---\nname: deploys\n---\nShip it\n')
  assert.equal(await skillService.read({ botId: 'ag_skillprv', name: 'deploys' }), undefined)
  await assert.rejects(skillService.learn({ botId: 'ag_skilltst', path: '../etc', body: 'x' }), { status: 400 })
  await assert.rejects(skillService.learn({ botId: 'ag_skilltst', path: 'research/arxiv', body: 'x' }), { status: 400 })
})

test('a bot keeps at most 10 learned skills: the 11th is refused with its list, an update still goes through, and deleting one makes room', async () => {
  await db.insertInto('agent').values({ id: 'ag_skillcap', name: 'Capped', owner_id: 'usr_skillown', instructions: '# Capped', model: 'claude:sonnet', net: 11, channel_key: seal('k'.repeat(32)) }).execute()
  for (let n = 1; n <= LEARNED_LIMIT; n++) await skillService.learn({ botId: 'ag_skillcap', path: `s${n}`, body: `---\ndescription: Step ${n}.\n---\n` })
  assert.equal((await skillService.learned('ag_skillcap'))[0], '- s1: Step 1.')
  await assert.rejects(skillService.learn({ botId: 'ag_skillcap', path: 'one-more', body: 'x' }), (err: Error) => /delete_skill[\s\S]*- s10: Step 10\./.test(err.message))
  await skillService.learn({ botId: 'ag_skillcap', path: 's1', body: '---\ndescription: Better.\n---\n' })
  await skillService.forget({ botId: 'ag_skillcap', path: 's2' })
  await skillService.learn({ botId: 'ag_skillcap', path: 'one-more', body: 'x' })
  assert.equal((await skillService.learned('ag_skillcap')).length, LEARNED_LIMIT)
})

test('a new skill named like one the bot has is refused with that name; an update or an unrelated name goes through', async () => {
  await db.insertInto('agent').values({ id: 'ag_skilldup', name: 'Dup', owner_id: 'usr_skillown', instructions: '# Dup', model: 'claude:sonnet', net: 12, channel_key: seal('k'.repeat(32)) }).execute()
  await skillService.learn({ botId: 'ag_skilldup', path: 'gmail-triage', body: '---\nname: gmail-triage\n---\n' })
  await skillService.learn({ botId: 'ag_skilldup', path: 'social/x-scheduler', body: 'x' })
  for (const path of ['gmail-triage-and-drafts', 'Gmail_Triage', 'x-scheduling']) await assert.rejects(skillService.learn({ botId: 'ag_skilldup', path, body: 'x' }), { status: 400, message: /(gmail-triage|social\/x-scheduler)\. Update that one/ })
  await assert.rejects(skillService.learn({ botId: 'ag_skilldup', path: 'mail', body: '---\nname: gmail triage\n---\n' }), { message: /gmail-triage/ })
  await skillService.learn({ botId: 'ag_skilldup', path: 'gmail-triage', body: 'better' })
  await skillService.learn({ botId: 'ag_skilldup', path: 'invoices', body: 'x' })
  assert.equal((await skillService.learned('ag_skilldup')).length, 3)
})
