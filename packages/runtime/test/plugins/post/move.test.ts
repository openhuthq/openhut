import { test } from 'node:test'
import assert from 'node:assert/strict'
import { moveToInstructions, rulesText } from '../../../src/plugins/post/move.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { recordsService } from '../../../src/server/platform/records.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { threadService } from '../../../src/server/threads/thread-service.ts'
import { HOME } from '../../../src/server/team/home.ts'

await migrate()
await db.insertInto('person').values({ id: 'usr_moveown1', email: 'move@example.com', role: 'owner', removed_at: null }).execute()
const notify = JSON.stringify({ default: { platform: 'discord', chat_id: '111', chat_name: '#alerts' }, rules: 'Outages go to #alerts.' })
for (const [id, name, stored, net] of [['ag_movepol1', 'Police', notify, 97], ['ag_moveops1', 'Ops', null, 98]] as const) {
  await db.insertInto('agent').values({ id, name, owner_id: 'usr_moveown1', instructions: `You are ${name}.`, model: 'sonnet', net, channel_key: seal('k'.repeat(48)), notify: stored, wanted: 'running' }).execute()
  await recordsService.put({ collection: 'agent', id, workspace: HOME, value: { name, instructions: `You are ${name}.`, face: null, wanted: 'running', autoArchiveDays: 1, featured: false, createdAt: new Date().toISOString() } })
}
const discord = JSON.stringify({ platform: 'discord', chat_id: '222', chat_type: 'group', chat_name: 'ops', place: '#ops' })
const app = JSON.stringify({ platform: 'api_server', chat_id: 'ag_moveops1', place: 'the OpenHut app' })
await db.insertInto('inbox_source').values([
  { id: 'rt_movedisc', agent_id: 'ag_moveops1', kind: 'schedule', name: 'Check deploys', plan: 'Look at the deploys.', cron: '0 9 * * *', origin: discord },
  { id: 'rt_moveapp1', agent_id: 'ag_moveops1', kind: 'schedule', name: 'Morning note', plan: 'Say hi.', cron: '0 8 * * *', origin: app },
  { id: 'wh_movedisc', agent_id: 'ag_moveops1', kind: 'webhook', name: 'DO alerts', origin: discord },
  { id: 'rt_movethrd', agent_id: 'ag_moveops1', kind: 'schedule', name: 'Chase Acme', plan: 'Nudge Acme.', cron: '0 10 * * *', origin: JSON.stringify({ platform: 'api_server', chat_id: 'th_moveold1', place: 'the OpenHut app' }) },
]).execute()
await db.insertInto('chat_thread').values({ id: 'th_moveold1', agent_id: 'ag_moveops1', key: 'discord:222:x', title: 'CPU high', origin: JSON.stringify({ platform: 'webhook', label: 'DO alerts' }), channel: 'discord', place: discord }).execute()
await db.insertInto('inbox_thread').values({ source_id: 'wh_movedisc', group_key: '', thread_id: 'th_moveold1' }).execute()

const instructionsOf = async (id: string) => ((await recordsService.get({ collection: 'agent', workspace: HOME, id }))?.value as { instructions: string }).instructions

test('the notify rules and usual place move into the agent\'s instructions', () => {
  assert.equal(rulesText(notify), '## Where to post\nYour usual place to post is #alerts: post_message posts there when you leave place out.\nOutages go to #alerts.')
  assert.equal(rulesText(JSON.stringify({ default: null, rules: '' })), '')
  assert.equal(rulesText(null), '')
})

test('at boot, notify rules, routine places and webhook channels move into instructions once, and running it again changes nothing', async () => {
  await moveToInstructions()
  await moveToInstructions()
  assert.equal(await instructionsOf('ag_movepol1'), `You are Police.\n\n${rulesText(notify)}`)
  assert.equal(await instructionsOf('ag_moveops1'), 'You are Ops.\n\nWhen webhook "DO alerts" (wh_movedisc) is called, post your result in #ops with post_message.')
  const routine = await db.selectFrom('inbox_source').selectAll().where('id', '=', 'rt_movedisc').executeTakeFirstOrThrow()
  assert.equal(routine.plan, 'Look at the deploys.\nPost your result in #ops with post_message.')
  const origin = JSON.parse(routine.origin) as { platform: string; chat_id: string }
  assert.equal(origin.platform, 'api_server')
  assert.equal((await threadService.get({ id: origin.chat_id })).title, 'Check deploys')
  const fromThread = await db.selectFrom('inbox_source').selectAll().where('id', '=', 'rt_movethrd').executeTakeFirstOrThrow()
  assert.equal(fromThread.plan, 'Nudge Acme.\nPost your result in #ops with post_message.')
  assert.notEqual(JSON.parse(fromThread.origin).chat_id, 'th_moveold1')
  assert.equal((await db.selectFrom('inbox_source').select('origin').where('id', '=', 'rt_moveapp1').executeTakeFirstOrThrow()).origin, app)
  assert.equal(JSON.parse((await db.selectFrom('inbox_source').select('origin').where('id', '=', 'wh_movedisc').executeTakeFirstOrThrow()).origin).platform, 'api_server')
  assert.deepEqual(await db.selectFrom('inbox_thread').selectAll().where('source_id', '=', 'wh_movedisc').execute(), [])
  assert.equal(((await recordsService.get({ collection: 'routine', workspace: HOME, id: 'rt_movedisc' }))?.value as { plan: string }).plan, routine.plan)
})
