import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { CoderRun } from '@openhut/common/threads/coder.ts'
import { coderRuns, startRun, statusOf } from '../../../src/plugins/claude-code/run.ts'
import { inbox } from '../../../src/plugins/inbox/inbox.ts'
import { agentd } from '../../../src/server/platform/agentd.ts'
import { sleep } from '../../../src/server/agents/sleep.ts'
import { db, migrate } from '../../../src/server/platform/db.ts'
import { seal } from '../../../src/server/platform/secrets.ts'
import { addPeople } from '../../server/people.ts'

const home = mkdtempSync(join(tmpdir(), 'coder-home-'))
const fake = join(home, 'fake-claude.mjs')
writeFileSync(fake, `
import { readFileSync } from 'node:fs'
const mode = readFileSync(process.env.HOME + '/mode', 'utf8').trim()
const session = process.argv[2]
const say = (event) => console.log(JSON.stringify(event))
const tool = (name, input) => say({ type: 'assistant', message: { content: [{ type: 'tool_use', name, input }] } })
say({ type: 'system', subtype: 'init', session_id: 'ses_1' })
if (mode === 'big') for (let i = 0; i < 3000; i++) { say({ type: 'user', message: { content: [{ type: 'tool_result', content: 'x'.repeat(2000) }] } }); tool('Read', { file_path: '/app/src/f' + i + '.ts' }) }
if (!session) tool('TodoWrite', { todos: [{ content: 'Find the button', status: 'completed' }, { content: 'Fix it', status: 'in_progress' }] })
if (mode === 'crash' && !session) process.exit(1)
tool('Edit', { file_path: '/app/button.tsx', old_string: 'a', new_string: 'b\\nc' })
say({ type: 'result', subtype: 'success', is_error: false, result: session ? 'Picked up and fixed it.' : 'Fixed the button.' })
`)
const run = promisify(execFile)
agentd.exec = async ({ command }) => run('sh', ['-c', command], { env: { ...process.env, HOME: home }, maxBuffer: 1 << 20 })
  .then(({ stdout }) => ({ output: stdout.slice(-60_000), code: 0, timedOut: false }), (err: { stdout?: string; code?: number }) => ({ output: err.stdout ?? '', code: err.code ?? 1, timedOut: false }))
sleep.awake = async () => {}
const launch = ({ session }: { session?: string }) => `node ${fake} ${session ?? ''}`
const woken: string[] = []
mock.method(inbox, 'receive', async ({ said }: { said: { text: string }[] }) => { woken.push(said[0]!.text) })

await migrate()
await addPeople({ id: 'usr_coderown', email: 'coderown@example.com', role: 'owner', removed_at: null })
await db.insertInto('agent').values({ id: 'ag_coderrun', name: 'Builder', owner_id: 'usr_coderown', instructions: '#', model: 'sonnet', net: 97, channel_key: seal('k'.repeat(48)) }).execute()

const start = (mode: string) => {
  writeFileSync(join(home, 'mode'), mode)
  return startRun({ agentId: 'ag_coderrun', threadId: 'ag_coderrun', coder: 'claude', launch, brief: 'Fix it', repo: home, title: 'Fix the button' })
}
const idOf = (said: string) => said.match(/run (cr_\w+)/)![1]!
const card = async (id: string): Promise<CoderRun> => {
  const row = await db.selectFrom('coder_run').innerJoin('message', 'message.id', 'coder_run.message_id').select('message.body').where('coder_run.id', '=', id).executeTakeFirstOrThrow()
  return (JSON.parse(row.body) as { parts: { data: CoderRun }[] }).parts[0]!.data
}
async function settle(id: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    await coderRuns.round()
    if ((await card(id)).status !== 'working') return
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  assert.fail('the run never finished')
}

test('the tool returns at once, the card follows the run to the end, and the agent is woken with the result', async () => {
  woken.length = 0
  const said = await start('ok')
  assert.match(said, /is working on "Fix the button" as run cr_\w+, in the background with no time limit/)
  const id = idOf(said)
  assert.equal((await card(id)).status, 'working', 'the card is in the chat before Claude Code does anything')
  await settle(id)
  const done = await card(id)
  assert.equal(done.status, 'done')
  assert.equal(done.text, 'Fixed the button.')
  assert.deepEqual(done.plan.map((item) => item.state), ['done', 'doing'])
  assert.deepEqual(done.files, [{ path: '/app/button.tsx', added: 2, removed: 1 }])
  assert.equal(woken.length, 1)
  assert.match(woken[0]!, /run cr_\w+ \("Fix the button"\): done\.\nIt said: Fixed the button\.[\s\S]*Read the diff/)
  await coderRuns.round()
  assert.equal(woken.length, 1, 'a finished run is never followed or announced again')
  assert.match(await statusOf({ agentId: 'ag_coderrun', id }), /: done\./)
})

test('a run cut off before it finished is picked up again in the same session', async () => {
  woken.length = 0
  const id = idOf(await start('crash'))
  await settle(id)
  const done = await card(id)
  assert.equal(done.status, 'done')
  assert.equal(done.text, 'Picked up and fixed it.')
  const row = await db.selectFrom('coder_run').select(['restarts']).where('id', '=', id).executeTakeFirstOrThrow()
  assert.equal(row.restarts, 1)
})

test('a long log is read in pieces from where the last read stopped, skipping tool results', async () => {
  const id = idOf(await start('big'))
  await settle(id)
  const done = await card(id)
  assert.equal(done.status, 'done')
  assert.equal(done.steps.length, 3001, 'every step is counted although the log is far over one exec answer')
})

test('a run that never starts says so on its card and to the agent, without a wake', async () => {
  woken.length = 0
  const exec = agentd.exec
  agentd.exec = async () => ({ output: '', code: -1, timedOut: true })
  const said = await start('ok').finally(() => { agentd.exec = exec })
  assert.match(said, /didn't start: its computer gave no answer/)
  const row = await db.selectFrom('coder_run').select('id').orderBy('started_at', 'desc').executeTakeFirstOrThrow()
  assert.equal((await card(row.id)).status, 'failed')
  assert.equal(woken.length, 0)
})
