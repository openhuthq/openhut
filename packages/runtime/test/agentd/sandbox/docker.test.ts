import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync } from 'node:fs'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

const base = mkdtempSync(`${tmpdir()}/agentd-docker-`)
const DATA = `${base}/data`
const SOCK = `${base}/agentd.sock`
Object.assign(process.env, { OPENHUT_FAKE_SANDBOX: '1', AGENTD_DATA: DATA, AGENTD_SOCK: SOCK })

const { server } = await import('../../../src/agentd/agentd.ts')
const { boxes } = await import('../../../src/agentd/sandbox/memory.ts')
const { createArgs } = await import('../../../src/agentd/sandbox/docker.ts')
if (!server.listening) await once(server, 'listening')
after(() => server.close())

const HEALTH = fileURLToPath(new URL('../../../../../install/box-health.mjs', import.meta.url))
const DIGEST = 'ghcr.io/openhut/agent@sha256:0123'
const FILES = { 'box.json': '{}\n', 'env.sh': '' }
const BARE = new Set(['--init', '--read-only'])

test('docker create gets the agent box flags, mounts and limits', async () => {
  const id = 'ag_abcd1234'
  const reply = await ask({ cmd: 'apply', id, net: 7, browser: false, running: false, files: FILES })
  assert.deepEqual(reply, { ok: true, applied: id, change: 'created' })
  const spec = boxes.get(id)?.spec
  assert.ok(spec)
  assert.deepEqual(flags(createArgs({ spec: { ...spec, image: DIGEST }, gvisor: true })), flags(expectedArgs({ id, net: 7, memory: '1g', cpus: '1', tmp: '256m' })))
  const plain = createArgs({ spec: { ...spec, image: DIGEST }, gvisor: false })
  assert.equal(plain.includes('runsc'), false)
  const gvisor = flags(expectedArgs({ id, net: 7, memory: '1g', cpus: '1', tmp: '256m' }))
  assert.deepEqual(flags(plain), { ...gvisor, flags: gvisor.flags.filter((flag) => flag !== '--runtime runsc') })
})

test('apply recreates a sandbox made by an older spec, like a Large one, at the one size every agent has', async () => {
  const id = 'ag_efgh5678'
  const files = FILES
  await ask({ cmd: 'apply', id, net: 8, browser: false, running: false, files })
  Object.assign(boxes.get(id)?.spec ?? {}, { memoryMib: 2048, cpus: 2, labels: { 'openhut.spec': '3', 'openhut.size': 'large', 'openhut.computer': 'off' } })
  assert.deepEqual(await ask({ cmd: 'apply', id, net: 8, size: 'large', browser: false, files, running: true }), { ok: true, applied: id, change: 'created' })
  assert.deepEqual(boxes.get(id)?.spec.labels, { 'openhut.spec': 'agent-2', 'openhut.computer': 'off' })
  assert.deepEqual([boxes.get(id)?.spec.memoryMib, boxes.get(id)?.spec.cpus], [1024, 1])
  assert.deepEqual(await ask({ cmd: 'ps' }), { ok: true, states: { ag_abcd1234: 'created', [id]: 'running' } })
  assert.deepEqual(await ask({ cmd: 'rm', id }), { ok: true, removed: id })
  assert.equal(boxes.has(id), false)
})

function expectedArgs({ id, net, memory, cpus, tmp }: { id: string; net: number; memory: string; cpus: string; tmp: string }) {
  const readOnly = (src: string, dst: string) => ['--mount', `type=bind,src=${src},dst=${dst},readonly`]
  return [
    'create',
    ...['--name', `ag-${id}`, '--hostname', id, '--restart', 'no'],
    ...['--label', `openhut.agent=${id}`, '--label', `agent.digest=${DIGEST}`, '--label', 'openhut.spec=agent-2', '--label', 'openhut.computer=off'],
    ...['--runtime', 'runsc', '--user', '10000:10000', '--init', '--entrypoint', 'node'],
    ...['--read-only', '--tmpfs', `/tmp:rw,nosuid,size=${tmp}`, '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges'],
    ...['--pids-limit', '512', '--memory', memory, '--cpus', cpus, '--log-opt', 'max-size=10m', '--log-opt', 'max-file=3'],
    ...['--network', `ag-${id}`, '--ip', `10.200.${net}.2`],
    ...['-e', 'HOME=/opt/data/home', '-e', 'USER=agent'],
    ...readOnly('/etc/agentd/resolv.conf', '/etc/resolv.conf'),
    ...['--mount', `type=bind,src=${DATA}/agents/${id},dst=/opt/data`],
    ...readOnly(`${DATA}/agent-conf/${id}/box.json`, '/opt/openhut/box.json'),
    ...readOnly(`${DATA}/agent-conf/${id}/env.sh`, '/opt/openhut/env.sh'),
    ...readOnly(HEALTH, '/opt/openhut/box-health.mjs'),
    ...[DIGEST, '/opt/openhut/box-health.mjs', '/opt/openhut/box.json'],
  ]
}

function flags(args: string[]) {
  const pairs: string[] = []
  let at = 1
  for (; at < args.length && args[at].startsWith('-'); at += BARE.has(args[at]) ? 1 : 2) pairs.push(BARE.has(args[at]) ? args[at] : `${args[at]} ${args[at + 1]}`)
  return { command: args[0], flags: pairs.sort(), image: args.slice(at) }
}

function ask(request: Record<string, unknown>): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const sock = connect(SOCK)
    let body = ''
    sock.setEncoding('utf8')
    sock.on('data', (chunk: string) => { body += chunk })
    sock.on('end', () => resolve(JSON.parse(body)))
    sock.on('error', reject)
    sock.write(`${JSON.stringify(request)}\n`)
  })
}

