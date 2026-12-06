import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { agentd } from '../../../src/server/platform/agentd.ts'
import { agentService } from '../../../src/server/agents/agent-service.ts'
import { CAP_MS, IDLE_MS, sleep } from '../../../src/server/computers/sleep.ts'
import { idle } from '../../../src/server/computers/idle.ts'
import { turns } from '../../../src/server/threads/turns.ts'

await migrate()
await db.insertInto('person').values({ id: 'usr_sleeper', email: 'sleeper@example.com', role: 'owner' }).execute()
const agent = (id: string, net: number) => db.insertInto('agent').values({ id, name: id, owner_id: 'usr_sleeper', instructions: '#', model: 'sonnet', net, channel_key: seal('k'.repeat(32)) }).execute()
for (const [id, net] of [['ag_sleepone', 1], ['ag_sleeptwo', 2]] as const) await agent(id, net)

const calls: string[] = []
let processes: string[] = []
let resumed = true
mock.method(agentd, 'resume', async ({ id }: { id: string }) => { calls.push(`resume ${id}`); return { resumed } })
mock.method(agentd, 'pause', async ({ id }: { id: string }) => { calls.push(`pause ${id}`); return { paused: true } })
mock.method(agentd, 'processes', async () => ({ processes }))
const reapply = mock.method(agentService, 'reapply', async () => undefined)
const row = (id: string) => db.selectFrom('agent').select(['awake', 'last_active_at']).where('id', '=', id).executeTakeFirstOrThrow()
const quietFor = (id: string, ms: number) => db.updateTable('agent').set({ last_active_at: new Date(Date.now() - ms) }).where('id', '=', id).execute()

test('new agents are asleep; a turn wakes one once, and a resume with no container sets it up instead', async () => {
  assert.equal((await row('ag_sleepone')).awake, false)
  await sleep.awake('ag_sleepone')
  await sleep.awake('ag_sleepone')
  assert.deepEqual(calls.splice(0), ['resume ag_sleepone'])
  assert.equal((await row('ag_sleepone')).awake, true)
  resumed = false
  await sleep.awake('ag_sleeptwo')
  resumed = true
  assert.equal(reapply.mock.callCount(), 1)
})

test('the sweep pauses an agent quiet for 10 minutes, keeps one with a turn, a recent touch or a background job, and pauses at the cap anyway', async () => {
  await quietFor('ag_sleepone', IDLE_MS - 60_000)
  await quietFor('ag_sleeptwo', IDLE_MS + 60_000)
  processes = ['tini', 'hermes', 'node', 'npm']
  assert.deepEqual(await sleep.sweep(), [])
  processes = ['tini', 'hermes', 'python3', 'chrome']
  assert.deepEqual(await sleep.sweep(), ['ag_sleeptwo'])
  assert.equal((await row('ag_sleeptwo')).awake, false)
  processes = ['npm']
  await quietFor('ag_sleepone', CAP_MS + 1)
  assert.deepEqual(await sleep.sweep(), ['ag_sleepone'])
})

test('a busy agent never pauses', async () => {
  await sleep.awake('ag_sleepone')
  await quietFor('ag_sleepone', CAP_MS + 1)
  let open = () => undefined as void
  const done = turns.start({ id: 'msg_sleepbsy', thread: 'th_sleepbsy', agentId: 'ag_sleepone', run: () => new Promise<void>((resolve) => { open = resolve }), save: async () => undefined })
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.deepEqual(await sleep.sweep(), [])
  open()
  await done
})

test('a pre-wake runs at most once per agent every 2 minutes', async () => {
  calls.length = 0
  assert.equal(await sleep.wake('ag_sleeptwo'), true)
  assert.equal(await sleep.wake('ag_sleeptwo'), false)
  assert.deepEqual(calls, ['resume ag_sleeptwo'])
})

test('the install is idle only with no turn, no agent awake and no recent input, and says when the next routine is due', async () => {
  assert.equal((await idle()).idle, false)
  await db.updateTable('agent').set({ awake: false }).execute()
  const at = new Date(Date.now() + 3_600_000)
  await db.insertInto('inbox_source').values({ id: 'rt_sleepnxt', agent_id: 'ag_sleepone', kind: 'schedule', name: 'Digest', origin: '{}', next_run_at: at }).execute()
  assert.deepEqual(await idle(), { object: 'idle', idle: true, nextRoutineAt: at.toISOString() })
})
