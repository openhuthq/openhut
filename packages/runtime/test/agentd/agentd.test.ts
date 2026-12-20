import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const data = mkdtempSync(join(tmpdir(), 'agentd-'))
const sock = join(data, 'agentd.sock')
Object.assign(process.env, { OPENHUT_FAKE_SANDBOX: '1', AGENTD_DATA: data, AGENTD_SOCK: sock })
const { server } = await import('../../src/agentd/agentd.ts')
const { MAX_FILE_BASE64 } = await import('../../src/agentd/files/uploads.ts')
const { createArgs } = await import('../../src/agentd/computers/docker.ts')
const { inMemory } = await import('../../src/agentd/computers/memory.ts')
if (!server.listening) await once(server, 'listening')
after(() => server.close())

const FILES = { 'box.json': '{"env":{}}\n', 'env.sh': 'export A=1\n' }

test('a pause outlasts the runtime re-applying the bot\'s files, and ends when it is lifted', { timeout: 10_000 }, async () => {
  const id = 'ag_holdap01'
  await pausing(id)
  assert.equal(policy(id), 'deny')
  assert.equal((await call({ cmd: 'apply', id, net: 1, files: FILES, browser: true, running: true })).ok, true)
  assert.equal(policy(id), 'deny')
  assert.equal((await call({ cmd: 'computer-pause', id, on: false })).ok, true)
  assert.equal(policy(id), 'allow')
})

test('removing a paused bot leaves agentd running', { timeout: 10_000 }, async () => {
  const id = 'ag_holdrm01'
  await pausing(id)
  assert.equal((await call({ cmd: 'rm', id })).ok, true)
  assert.equal((await call({ cmd: 'ps' })).ok, true)
})

test('a write body over the limit is refused', async () => {
  const reply = await call({ cmd: 'write', id: 'ag_bigwrite', path: 'home/uploads/big.txt', body: 'A'.repeat(MAX_FILE_BASE64 + 4) })
  assert.equal(reply.ok, false, JSON.stringify(reply))
  assert.match(reply.error ?? '', /too large/, JSON.stringify(reply))
})

test('a delete that came by sync keeps the bot in a 30-day trash; old trash is purged', async () => {
  const id = 'ag_trashme1'
  assert.equal((await call({ cmd: 'apply', id, net: 3, files: FILES, browser: false, running: false })).ok, true)
  mkdirSync(join(data, 'trash', `${Date.now() - 31 * 24 * 60 * 60_000}-ag_oldtrash`), { recursive: true })
  assert.equal((await call({ cmd: 'rm', id, trash: true })).ok, true)
  const kept = readdirSync(join(data, 'trash'))
  assert.equal(kept.length, 1)
  assert.match(kept[0], /-ag_trashme1$/)
  assert.equal(existsSync(join(data, 'trash', kept[0], 'conf', 'box.json')), true)
  assert.equal((await call({ cmd: 'ps' })).states?.[id], undefined)
})

test('apply brings the computer to what was asked: created, started, left alone, restarted, paused and woken', async () => {
  const id = 'ag_applyst1'
  const apply = (more: object) => call({ cmd: 'apply', id, net: 2, files: FILES, browser: false, ...more })
  assert.equal((await apply({ running: false })).change, 'created')
  assert.equal((await call({ cmd: 'ps' })).states?.[id], 'created')
  assert.equal((await apply({ running: true })).change, 'started')
  assert.equal((await apply({ running: true })).change, 'none')
  assert.equal((await apply({ running: true, force: true })).change, 'restarted')
  assert.equal((await apply({ running: true, browser: true })).change, 'created')
  assert.equal((await call({ cmd: 'ps' })).states?.[id], 'running')
  assert.equal((await apply({ running: false, browser: true })).change, 'paused')
  assert.equal((await call({ cmd: 'ps' })).states?.[id], 'paused')
  assert.equal((await apply({ running: false, browser: true })).change, 'none')
  assert.equal((await apply({ running: true, browser: true })).change, 'started')
  assert.equal((await call({ cmd: 'ps' })).states?.[id], 'running')
})

test('pause and resume: resume unpauses, starts a stopped one, and says when there is nothing to resume', async () => {
  const id = 'ag_pausing1'
  assert.equal((await call({ cmd: 'resume', id })).resumed, false)
  await call({ cmd: 'apply', id, net: 6, files: FILES, browser: false, running: true })
  assert.equal((await call({ cmd: 'pause', id })).paused, true)
  assert.equal((await call({ cmd: 'ps' })).states?.[id], 'paused')
  assert.deepEqual((await call({ cmd: 'top', id })).processes, [])
  assert.equal((await call({ cmd: 'resume', id })).resumed, true)
  assert.equal((await call({ cmd: 'ps' })).states?.[id], 'running')
  await call({ cmd: 'stop', id })
  assert.equal((await call({ cmd: 'resume', id })).resumed, true)
  assert.equal((await call({ cmd: 'ps' })).states?.[id], 'running')
})

test('a running bot takes new files live, and a new computer spec waits for a restart unless asked for one', async () => {
  const id = 'ag_livekey1'
  const apply = (files: object, more: object = {}) => call({ cmd: 'apply', id, net: 5, browser: false, running: true, restart: false, files: { ...FILES, ...files }, ...more })
  assert.equal((await apply({})).change, 'created')
  assert.equal((await apply({ 'env.sh': 'export A=2\n' })).change, 'none')
  assert.equal(readFileSync(join(data, 'agent-conf', id, 'env.sh'), 'utf8'), 'export A=2\n')
  assert.equal((await apply({}, { browser: true })).change, 'pending', 'the browser toggle waits')
  assert.equal((await apply({}, { browser: true, restart: true })).change, 'created')
})

test('docker create locks the computer down, limits it and mounts only its own files', async () => {
  const id = 'ag_abcd1234'
  await call({ cmd: 'apply', id, net: 7, files: FILES, browser: false, running: false })
  const spec = inMemory.get(id)!.spec
  const args = createArgs({ spec, gvisor: true }).join(' ')
  for (const flag of ['--runtime runsc', '--user 10000:10000', '--read-only', '--cap-drop ALL', '--security-opt no-new-privileges', '--pids-limit 512', '--memory 1024m', '--cpus 1', `--network ag-${id} --ip 10.200.7.2`, '--tmpfs /tmp:rw,nosuid,size=256m']) assert.ok(args.includes(flag), flag)
  assert.deepEqual(spec.mounts.filter((mount) => !mount.readOnly), [{ host: `${data}/agents/${id}`, guest: '/opt/data', readOnly: false }])
  assert.ok(spec.mounts.every((mount) => args.includes(`src=${mount.host},dst=${mount.guest}${mount.readOnly ? ',readonly' : ''}`)))
  assert.equal(createArgs({ spec, gvisor: false }).includes('runsc'), false)
})

test('apply recreates a computer made by an older spec', async () => {
  const id = 'ag_efgh5678'
  const apply = { cmd: 'apply', id, net: 8, files: FILES, browser: false, running: true }
  await call(apply)
  Object.assign(inMemory.get(id)!.spec, { memoryMib: 2048, labels: { 'openhut.spec': '3' } })
  assert.equal((await call(apply)).change, 'created')
  assert.equal(inMemory.get(id)!.spec.memoryMib, 1024)
})

async function pausing(id: string): Promise<void> {
  assert.equal((await call({ cmd: 'apply', id, net: 1, files: FILES, browser: true, running: true })).ok, true)
  assert.equal((await call({ cmd: 'computer-pause', id, on: true })).ok, true)
}

async function call(request: object): Promise<{ ok: boolean; change?: string; error?: string; states?: Record<string, string>; body?: string | null; paused?: boolean; resumed?: boolean; processes?: string[] }> {
  const client = connect(sock)
  client.write(`${JSON.stringify(request)}\n`)
  let reply = ''
  for await (const chunk of client) reply += chunk
  return JSON.parse(reply)
}

function policy(id: string): string {
  try {
    return JSON.parse(readFileSync(join(data, 'agent-conf', id, 'browser-policy.json'), 'utf8')).default
  } catch {
    return ''
  }
}
