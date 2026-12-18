import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { jobs } from '../../../src/plugins/coders/jobs.ts'
import { inbox } from '../../../src/plugins/inbox/inbox.ts'
import { agentd } from '../../../src/server/platform/agentd.ts'
import { sleep } from '../../../src/server/agents/sleep.ts'
import { migrate } from '../../../src/server/platform/db.ts'

const home = mkdtempSync(join(tmpdir(), 'job-home-'))
const run = promisify(execFile)
agentd.exec = async ({ command }) => run('sh', ['-c', command], { env: { ...process.env, HOME: home, OPENHUT_GATEWAY: '' } })
  .then(({ stdout }) => ({ output: stdout, code: 0, timedOut: false }), (err: { stdout?: string; code?: number }) => ({ output: err.stdout ?? '', code: err.code ?? 1, timedOut: false }))
sleep.awake = async () => {}
const AGENT = 'ag_jobrunner'
const woken: { where: unknown; text: string }[] = []
mock.method(inbox, 'receive', async (given: Parameters<typeof inbox.receive>[0]) => {
  woken.push({ where: given.where, text: given.said[0]!.text })
  return AGENT
})
await migrate()

const idOf = (said: string) => /job_[a-z0-9]+/.exec(said)![0]
const exited = async (id: string) => {
  for (let i = 0; i < 100 && !existsSync(join(home, '.openhut', 'jobs', `${id}.log.exit`)); i++) await new Promise((ok) => setTimeout(ok, 50))
}

test('a background job wakes its thread once, with its exit code and last lines', async () => {
  const id = idOf(await jobs.start({ agentId: AGENT, origin: {}, command: 'echo built; exit 3', description: 'Build the app' }))
  await exited(id)
  assert.equal(await jobs.ended({ agentId: AGENT, id }), true)
  assert.equal(woken.length, 1)
  assert.equal(woken[0]!.where, AGENT)
  assert.match(woken[0]!.text, /Build the app\) exited with code 3/)
  assert.match(woken[0]!.text, /built/)
  assert.equal(await jobs.ended({ agentId: AGENT, id }), true)
  assert.equal(woken.length, 1)
})

test('a job still running is checked again later, and a thread of another agent is never woken', async () => {
  const id = idOf(await jobs.start({ agentId: AGENT, origin: {}, command: 'sleep 2', description: 'Wait' }))
  assert.equal(await jobs.ended({ agentId: AGENT, id }), false)
  const other = idOf(await jobs.start({ agentId: AGENT, origin: {}, command: 'true', description: 'Sneak' }))
  await exited(other)
  writeFileSync(join(home, '.openhut', 'jobs', `${other}.json`), JSON.stringify({ threadId: 'th_someoneelse', description: 'Sneak' }))
  woken.length = 0
  assert.equal(await jobs.ended({ agentId: AGENT, id: other }), true)
  assert.equal(woken.length, 0)
})
