import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, type IncomingMessage } from 'node:http'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'

type Box = { id: string; state: string; name?: string; subdomain: string; labels: Record<string, string> }
const boxes = new Map<string, Box>()
const calls: string[] = []
const commands: { box: string; command: string; detached: boolean; stdin?: string }[] = []
let running = 'hermes\npython3\n'
let snapshot: 'missing' | 'saving' | 'ready' = 'missing'
let made = 0

const read = async (req: IncomingMessage) => {
  let text = ''
  for await (const chunk of req) text += chunk
  return text ? JSON.parse(text) as Record<string, unknown> : {}
}
const fake = createServer((req, res) => void (async () => {
  const body = await read(req)
  const path = (req.url ?? '').split('?')[0]!
  calls.push(`${req.method} ${path}`)
  const send = (status: number, value: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value))
  const box = boxes.get(path.split('/')[2] ?? '')
  if (req.method === 'GET' && path.startsWith('/saved-snapshots/')) {
    if (snapshot === 'missing') return send(404, { error: { message: 'not_found' } })
    return send(200, { snapshot: { status: snapshot === 'saving' ? (snapshot = 'ready', 'saving') : 'ready' } })
  }
  if (req.method === 'POST' && path === '/saved-snapshots') return snapshot = 'saving', send(200, {})
  if (req.method === 'POST' && path === '/sandboxes') {
    const id = `bx_${++made}`
    const labels = body.labels as Record<string, string>
    boxes.set(id, { id, state: 'ready', name: body.name as string | undefined, subdomain: `box-${made}`, labels })
    return send(200, { sandbox: boxes.get(id), hostedPorts: labels['openhut.agent'] ? [{ url: `https://box-${made}-8642.on.boat.dev` }] : [] })
  }
  if (req.method === 'GET' && path === '/sandboxes') {
    const all = [...boxes.values()].filter((each) => each.labels['openhut-env'] === 'cloud')
    const from = Number(new URL(req.url ?? '', 'http://x').searchParams.get('cursor') ?? 0)
    return send(200, { sandboxes: all.slice(from, from + 2), pageInfo: { nextCursor: from + 2 < all.length ? String(from + 2) : null } })
  }
  if (!box) return send(404, { error: { message: 'no such box' } })
  if (req.method === 'GET' && path.endsWith('/usage')) return send(200, { dollars: 0.25 })
  if (req.method === 'GET' && path.includes('/commands/')) return send(200, { running: false, exitCode: 0, stdout: '' })
  if (req.method === 'GET') return send(200, { sandbox: box })
  if (req.method === 'POST' && path.endsWith('/stop')) return box.state = 'archived', send(200, {})
  if (req.method === 'POST' && path.endsWith('/resume')) return box.state = 'ready', send(200, {})
  if (req.method === 'POST' && path.endsWith('/commands')) {
    commands.push({ box: box.id, command: String(body.command), detached: body.detached === true, stdin: body.stdin as string | undefined })
    return send(200, { processId: 'p1', exitCode: 0, stdout: String(body.command).includes('ps -o') ? running : '' })
  }
  if (req.method === 'PATCH') return box.name = body.name as string, send(200, { sandbox: box })
  if (req.method === 'DELETE') return boxes.delete(box.id), send(200, {})
  send(404, {})
})())
await new Promise<void>((done) => fake.listen(0, '127.0.0.1', done))
after(() => fake.close())

const data = mkdtempSync(join(tmpdir(), 'boat-'))
process.env.AGENTD_DATA = data
process.env.AGENTD_BOAT_URL = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`
process.env.AGENTD_BOAT_TOKEN = 'test'
const { boat } = await import('../../../src/agentd/sandbox/boat.ts')

mkdirSync(join(data, 'agent-conf/ag_boattest'), { recursive: true })
writeFileSync(join(data, 'agent-conf/ag_boattest/.env'), 'API_SERVER_KEY=k\n')
const plugins = mkdtempSync(join(tmpdir(), 'plugins-'))
writeFileSync(join(plugins, 'one.py'), 'print(1)\n')
const spec = {
  id: 'ag_boattest', image: 'hermes', cpus: 1, memoryMib: 512, user: '10000:10000', entrypoint: '/opt/hermes/bin/hermes', command: ['gateway', 'run'], env: { HOME: '/opt/data/home' },
  mounts: [{ host: join(data, 'agent-conf/ag_boattest/.env'), guest: '/opt/data/.env', readOnly: true }, { host: plugins, guest: '/opt/data/plugins', readOnly: true }],
  tmpfs: [], labels: { 'openhut.spec': '5' },
}

test('the first agent box waits for the agent snapshot, which is baked once and its bake box deleted', async () => {
  await boat.create(spec)
  assert.equal(snapshot, 'ready')
  assert.ok(calls.includes('POST /saved-snapshots'))
  assert.ok(commands.some((each) => each.stdin?.includes('docker export')), 'the bake unpacks the agent image')
  assert.deepEqual([...boxes.values()].map((box) => box.labels['openhut.agent']), ['ag_boattest'], 'only the agent box is left')
  assert.equal(await boat.address?.('ag_boattest'), 'https://box-2-8642.on.boat.dev')
})

test('applying again keeps the same box, so the agent keeps its files', async () => {
  await boat.create(spec)
  assert.equal(boxes.size, 1)
  await boat.create({ ...spec, labels: { 'openhut.spec': '6', 'openhut.harness': 'claude-code' } })
  assert.deepEqual((await boat.list())[0]!.labels['openhut.spec'], '6', 'a changed spec reads back as changed, or every reconcile recreates the box')
  await boat.create(spec)
})

test('running writes the agent files and starts Hermes in /opt/agent; pausing stops the box; waking resumes it', async () => {
  commands.length = 0
  await boat.set('ag_boattest', 'running')
  const [setup, start] = commands
  assert.match(setup!.stdin!, /base64 -d > '\/opt\/agent\/opt\/data\/\.env'/)
  assert.equal(setup!.detached, true, 'the setup may wait out a lazy restore, so it runs detached')
  assert.match(setup!.stdin!.split('\n')[0]!, /^n=0; while stat -f -c %T \/opt\/agent \| grep -q fuse/, 'it waits until \/opt\/agent is the real disk before mounting \/proc and \/dev')
  assert.match(setup!.stdin!, /tar -xz -C '\/opt\/agent\/opt\/data\/plugins'/)
  assert.equal(start!.detached, true)
  assert.match(start!.command, /^: 'OpenHut: run the hermes agent'; 'chroot' '--userspec=10000:10000' '\/opt\/agent' '\/bin\/sh' '-c' 'while :; do "\$@"; sleep 1; done' 'agent' '\/opt\/hermes\/bin\/hermes' 'gateway' 'run'$/)
  assert.deepEqual((await boat.list()).map(({ id, running }) => [id, running]), [['ag_boattest', true]])
  assert.deepEqual(await boat.processes('ag_boattest'), ['hermes', 'python3'])
  await boat.set('ag_boattest', 'paused')
  assert.deepEqual((await boat.list()).map(({ running, paused }) => [running, paused]), [[false, true]])
  calls.length = 0
  await boat.set('ag_boattest', 'running')
  assert.ok(calls.includes('POST /sandboxes/bx_2/resume'))
})

test('starting again relaunches an agent whose process died, and leaves a live one alone', async () => {
  commands.length = 0
  await boat.set('ag_boattest', 'running')
  assert.ok(!commands.some((each) => each.command.includes('chroot')), 'a live agent is not started twice')
  running = ''
  await boat.set('ag_boattest', 'running')
  running = 'hermes\npython3\n'
  assert.ok(commands.some((each) => each.command.includes('hermes')), 'a dead agent is launched again')
})

test('a changed spec on a running box reads as the old one until it is relaunched with it', async () => {
  await boat.set('ag_boattest', 'running')
  await boat.create({ ...spec, labels: { ...spec.labels, 'openhut.browser': 'on' } })
  assert.equal((await boat.list())[0]!.running, false, 'the new spec is not running yet, so the agent is due a start')
  commands.length = 0
  await boat.set('ag_boattest', 'running')
  assert.ok(commands.some((each) => each.command.includes('chroot')), 'starting relaunches it with the new spec')
  assert.equal((await boat.list())[0]!.labels['openhut.browser'], 'on')
  await boat.create(spec)
  await boat.set('ag_boattest', 'running')
})

test('reads on a stopped box share one wake and stop it once, and the agent starts only after they finish', async () => {
  await boat.set('ag_boattest', 'paused')
  calls.length = 0
  const reads = Array.from({ length: 5 }, () => boat.run({ spec, command: ['-c', 'true'] }))
  while (!calls.some((each) => each.endsWith('/resume'))) await new Promise((done) => setTimeout(done, 5))
  const started = boat.set('ag_boattest', 'running')
  await Promise.all(reads)
  assert.equal(calls.filter((each) => each.endsWith('/resume')).length, 1, 'one wake for the whole burst')
  assert.equal(calls.filter((each) => each.endsWith('/stop')).length, 1, 'stopped once, after the last read')
  await started
  assert.ok(calls.lastIndexOf('POST /sandboxes/bx_2/resume') > calls.indexOf('POST /sandboxes/bx_2/stop'), 'the start waits for the reads, then wakes the box')
})

test('at startup, older boxes are named and migrated: a running one in the background, a stopped ACP one woken and stopped again', async () => {
  const old = (id: string, harness: string, state: string) => {
    boxes.set(`bx_${id}`, { id: `bx_${id}`, state, name: 'openhut-agent-old', subdomain: `box-${id}`, labels: { 'openhut-env': 'cloud', 'openhut.agent': `ag_${id}`, 'openhut.harness': harness } })
    writeFileSync(join(data, 'boat', `ag_${id}.json`), JSON.stringify({ spec: { ...spec, id: `ag_${id}`, labels: { 'openhut.harness': harness } } }))
  }
  old('run', 'hermes', 'ready')
  old('cc', 'claude-code', 'archived')
  old('zz', 'hermes', 'archived')
  commands.length = 0
  calls.length = 0
  await boat.ready()
  while (!calls.includes('POST /sandboxes/bx_cc/stop')) await new Promise((done) => setTimeout(done, 20))
  const migrated = commands.filter((each) => each.command.startsWith(": 'OpenHut: apply box migrations'"))
  assert.deepEqual(migrated.map((each) => each.box).sort(), ['bx_cc', 'bx_run'])
  assert.match(migrated[0]!.stdin!, /0001-acp-adapters/)
  assert.ok(calls.includes('POST /sandboxes/bx_cc/resume'), 'a stopped Claude Code box is woken to migrate')
  assert.ok(!calls.includes('POST /sandboxes/bx_zz/resume'), 'a stopped Hermes box waits for its next launch')
  assert.equal(boxes.get('bx_cc')!.name, 'OpenHut claude-code agent ag_cc')
  assert.equal(JSON.parse(readFileSync(join(data, 'boat', 'ag_cc.json'), 'utf8')).migrated?.length, 12)
  for (const id of ['run', 'cc', 'zz']) boxes.delete(`bx_${id}`)
})

test('costs are per agent; removing deletes the box', async () => {
  assert.deepEqual(await boat.costs?.(), { ag_boattest: 0.25 })
  await boat.remove('ag_boattest')
  assert.equal(boxes.size, 0)
})
