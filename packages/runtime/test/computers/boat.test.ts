import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, type IncomingMessage } from 'node:http'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'

type Box = { id: string; state: string; type?: string; subdomain: string; labels: Record<string, string> }
const boxes = new Map<string, Box>()
const calls: string[] = []
const commands: { box: string; command: string; detached: boolean; stdin?: string }[] = []
let meter = { dollars: 0.25, seconds: 300, billingMultiplier: 0.5 }
let running = 'node\n'
let snapshot: 'missing' | 'saving' | 'ready' = 'missing'
let made = 0
let frozen = ''
let stopping = 0
let resumed: Record<string, unknown> = {}
let startsLeft = 200
let refusal: { code: string; message: string; status?: number } | undefined

const read = async (req: IncomingMessage) => {
  let text = ''
  for await (const chunk of req) text += chunk
  return text ? JSON.parse(text) as Record<string, unknown> : {}
}
const fake = createServer((req, res) => void (async () => {
  const body = await read(req)
  const path = (req.url ?? '').split('?')[0]!
  calls.push(`${req.method} ${path}`)
  const send = (status: number, value: unknown) => res.writeHead(status, { 'content-type': 'application/json', ratelimit: `"ip";r=5;t=60, "starts-hour";r=${startsLeft};t=900` }).end(JSON.stringify(value))
  const box = boxes.get(path.split('/')[2] ?? '')
  if (req.method === 'GET' && path.startsWith('/saved-snapshots/')) {
    if (snapshot === 'missing') return send(404, { error: { message: 'not_found' } })
    return send(200, { snapshot: { status: snapshot === 'saving' ? (snapshot = 'ready', 'saving') : 'ready' } })
  }
  if (req.method === 'POST' && path === '/saved-snapshots') return snapshot = 'saving', send(200, {})
  if (req.method === 'POST' && path === '/sandboxes') {
    const id = `bx_${++made}`
    const labels = body.labels as Record<string, string>
    boxes.set(id, { id, state: 'ready', subdomain: `box-${made}`, labels })
    return send(200, { sandbox: boxes.get(id), hostedPorts: labels['openhut.agent'] ? [{ url: `https://box-${made}-8642.on.boat.dev` }] : [] })
  }
  if (req.method === 'GET' && path === '/sandboxes') {
    const all = [...boxes.values()].filter((each) => each.labels['openhut-env'] === 'cloud')
    const from = Number(new URL(req.url ?? '', 'http://x').searchParams.get('cursor') ?? 0)
    return send(200, { sandboxes: all.slice(from, from + 2), pageInfo: { nextCursor: from + 2 < all.length ? String(from + 2) : null } })
  }
  if (!box) return send(404, { error: { message: 'no such box' } })
  if (req.method === 'GET' && path.endsWith('/usage')) return send(200, meter)
  if (req.method === 'GET' && path.includes('/commands/')) return send(200, { running: false, exitCode: 0, stdout: '' })
  if (req.method === 'GET') return send(200, { sandbox: box })
  if (req.method === 'POST' && path.endsWith('/stop')) return frozen = frozen === box.id ? '' : frozen, box.state = 'archived', send(200, {})
  if (req.method === 'POST' && path.endsWith('/resume') && refusal) return send(refusal.status ?? 409, { error: refusal })
  if (req.method === 'POST' && path.endsWith('/resume') && stopping-- > 0) return send(409, { error: { code: 'sandbox_stopping', message: 'still stopping' } })
  if (req.method === 'POST' && path.endsWith('/resume')) return resumed = body, box.state = 'ready', send(200, {})
  if (req.method === 'POST' && path.endsWith('/commands') && box.id === frozen) return
  if (req.method === 'POST' && path.endsWith('/commands')) {
    commands.push({ box: box.id, command: String(body.command), detached: body.detached === true, stdin: body.stdin as string | undefined })
    return send(200, { processId: 'p1', exitCode: 0, stdout: String(body.command).includes('ps -o') ? running : '' })
  }
  if (req.method === 'DELETE') return boxes.delete(box.id), send(200, {})
  send(404, {})
})())
await new Promise<void>((done) => fake.listen(0, '127.0.0.1', done))
after(() => fake.close())

const data = mkdtempSync(join(tmpdir(), 'boat-'))
process.env.AGENTD_DATA = data
process.env.AGENTD_BOAT_URL = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`
process.env.AGENTD_BOAT_TOKEN = 'test'
process.env.AGENTD_BOAT_FROZEN_MS = '200'
const { boat, FROZE } = await import('../../src/computers/boat.ts')

mkdirSync(join(data, 'agent-conf/ag_boattest'), { recursive: true })
writeFileSync(join(data, 'agent-conf/ag_boattest/box.json'), '{"env":{"API_SERVER_KEY":"k"}}\n', { mode: 0o600 })
const plugins = mkdtempSync(join(tmpdir(), 'plugins-'))
writeFileSync(join(plugins, 'one.py'), 'print(1)\n')
writeFileSync(join(data, 'agent-browser.sh'), '#!/bin/sh\n', { mode: 0o755 })
const spec = {
  id: 'ag_boattest', image: 'agent', cpus: 1, memoryMib: 512, user: '10000:10000', entrypoint: 'node', command: ['/opt/openhut/box-health.mjs', '/opt/openhut/box.json'], env: { HOME: '/opt/data/home' },
  mounts: [{ host: join(data, 'agent-conf/ag_boattest/box.json'), guest: '/opt/openhut/box.json', readOnly: true }, { host: plugins, guest: '/opt/data/plugins', readOnly: true }, { host: join(data, 'agent-browser.sh'), guest: '/usr/local/bin/agent-browser', readOnly: true }],
  tmpfs: [], labels: { 'openhut.spec': '5' },
}

test('the first bot box waits for the bot snapshot, which is baked once and its bake box deleted', async () => {
  await boat.create(spec)
  assert.equal(snapshot, 'ready')
  assert.ok(calls.includes('POST /saved-snapshots'))
  assert.ok(commands.some((each) => each.stdin?.includes('docker export')), 'the bake unpacks the bot image')
  assert.deepEqual([...boxes.values()].map((box) => box.labels['openhut.agent']), ['ag_boattest'], 'only the bot box is left')
  assert.equal(await boat.address?.('ag_boattest'), 'https://box-2-8642.on.boat.dev')
})

test('applying again keeps the same box, so the bot keeps its files', async () => {
  await boat.create(spec)
  assert.equal(boxes.size, 1)
  await boat.create({ ...spec, labels: { 'openhut.spec': '6' } })
  assert.deepEqual((await boat.list())[0]!.labels['openhut.spec'], '6', 'a changed spec reads back as changed, or every reconcile recreates the box')
  await boat.create(spec)
})

test('running writes the bot files and starts its health server in /opt/agent; pausing stops the box; waking resumes it', async () => {
  commands.length = 0
  await boat.set('ag_boattest', 'running')
  const [setup, start] = commands
  assert.match(setup!.stdin!, /base64 -d > '\/opt\/agent\/opt\/openhut\/box\.json'/)
  assert.match(setup!.stdin!, /chmod 755 '\/opt\/agent\/usr\/local\/bin\/agent-browser'/, 'an executable file stays runnable, like the agent-browser wrapper')
  assert.match(setup!.stdin!, /chmod 644 '\/opt\/agent\/opt\/openhut\/box\.json'/, 'every other file is readable, so the bot can read its own box.json and env.sh, even one that is private on the server')
  assert.equal(setup!.detached, true, 'the setup may wait out a lazy restore, so it runs detached')
  assert.match(setup!.stdin!.split('\n')[0]!, /^n=0; while stat -f -c %T \/opt\/agent \| grep -q fuse/, 'it waits until \/opt\/agent is the real disk before mounting \/proc and \/dev')
  assert.match(setup!.stdin!, /tar -xz -C '\/opt\/agent\/opt\/data\/plugins'/)
  assert.match(setup!.stdin!, /'--userspec=10000:10000' '\/opt\/agent' 'sh' '-c' 'cd \/opt\/data\/home && mkdir -p tmp && .*\/tmp\/.* >> \.boatignore; }' \|\| true$/, 'the bot gets ~/tmp, which Boat leaves out of the saved disk')
  assert.equal(start!.detached, true)
  assert.match(start!.command, /^: 'OpenHut: run the agent'; 'chroot' '--userspec=10000:10000' '\/opt\/agent' '\/bin\/sh' '-c' 'while :; do "\$@"; sleep 1; done' 'agent' 'node' '\/opt\/openhut\/box-health\.mjs' '\/opt\/openhut\/box\.json'$/)
  assert.deepEqual((await boat.list()).map(({ id, running }) => [id, running]), [['ag_boattest', true]])
  await boat.set('ag_boattest', 'paused')
  assert.deepEqual((await boat.list()).map(({ running, paused }) => [running, paused]), [[false, true]])
  calls.length = 0
  await boat.set('ag_boattest', 'running')
  assert.ok(calls.includes('POST /sandboxes/bx_2/resume'))
})

test('starting again relaunches a bot whose process died, and leaves a live one alone', async () => {
  commands.length = 0
  await boat.set('ag_boattest', 'running')
  assert.ok(!commands.some((each) => each.command.includes('chroot')), 'a live bot is not started twice')
  running = ''
  await boat.set('ag_boattest', 'running')
  running = 'node\n'
  assert.ok(commands.some((each) => each.command.includes('box-health')), 'a dead bot is launched again')
})

test('a wake that gets the same machine back sets nothing up again; a new machine, a changed spec or a frozen box does', async () => {
  const wake = async () => {
    commands.length = 0
    await boat.set('ag_boattest', 'running')
    return commands.some((each) => each.command.includes('box-health'))
  }
  await boat.set('ag_boattest', 'running')
  await boat.set('ag_boattest', 'paused')
  assert.equal(await wake(), false, 'its processes survived the stop')
  assert.equal((await boat.list())[0]!.running, true)
  await boat.set('ag_boattest', 'paused')
  running = ''
  assert.equal(await wake(), true, 'a new machine has none of them')
  running = 'node\n'
  await boat.set('ag_boattest', 'paused')
  await boat.create({ ...spec, labels: { ...spec.labels, 'openhut.spec': 'changed' } })
  assert.equal(await wake(), true, 'the old process runs the old spec')
  await boat.create(spec)
  await boat.set('ag_boattest', 'running')
})

test('a wake during a stop resumes at once, tries again when Boat says it is stopping, and names a size only to change it', async () => {
  const box = boxes.get('bx_2')!
  await boat.set('ag_boattest', 'paused')
  Object.assign(box, { state: 'archiving', type: 'default' })
  stopping = 1
  await boat.set('ag_boattest', 'running')
  assert.equal(box.state, 'ready')
  assert.ok(!('type' in resumed), 'the same size keeps the same machine')
  await boat.set('ag_boattest', 'paused')
  box.type = 'small'
  await boat.set('ag_boattest', 'running')
  assert.equal(resumed.type, 'default')
  box.type = undefined
})

test('a changed spec on a running box reads as the old one until it is relaunched with it', async () => {
  await boat.set('ag_boattest', 'running')
  await boat.create({ ...spec, labels: { ...spec.labels, 'openhut.computer': 'on' } })
  assert.equal((await boat.list())[0]!.running, false, 'the new spec is not running yet, so the bot is due a start')
  commands.length = 0
  await boat.set('ag_boattest', 'running')
  assert.ok(commands.some((each) => each.command.includes('chroot')), 'starting relaunches it with the new spec')
  assert.ok(commands.some((each) => `${each.command}${each.stdin}`.includes('tigervnc-standalone-server websockify openbox tint2')), 'a box made before the screen gets it on its first start with the computer on')
  assert.equal((await boat.list())[0]!.labels['openhut.computer'], 'on')
  await boat.create(spec)
  await boat.set('ag_boattest', 'running')
})

test('a sync pushes a changed file into the running box at once, and an unchanged one never', async () => {
  await boat.set('ag_boattest', 'running')
  commands.length = 0
  await boat.sync?.('ag_boattest')
  assert.equal(commands.length, 0)
  writeFileSync(join(data, 'agent-conf/ag_boattest/box.json'), '{"env":{"API_SERVER_KEY":"k2"}}\n')
  await boat.sync?.('ag_boattest')
  assert.ok(commands.some((each) => each.stdin?.includes(Buffer.from('{"env":{"API_SERVER_KEY":"k2"}}\n').toString('base64'))))
})

test('reads on a stopped box share one wake and stop it once, and the bot starts only after they finish', async () => {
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

test('a conf file changed after launch reaches the running box before its next command', async () => {
  await boat.set('ag_boattest', 'running')
  writeFileSync(join(data, 'agent-conf/ag_boattest/box.json'), '{"env":{"API_SERVER_KEY":"k","ANTHROPIC_BASE_URL":"x"}}\n')
  commands.length = 0
  await (await boat.exec({ id: 'ag_boattest', command: ['true'] })).exit
  assert.match(commands[0]!.stdin ?? '', /base64 -d > '\/opt\/agent\/opt\/openhut\/box\.json'/, 'the new file is written first')
  assert.match(commands[1]!.command, /true/)
  commands.length = 0
  await (await boat.exec({ id: 'ag_boattest', command: ['true'] })).exit
  assert.equal(commands.length, 1, 'an unchanged file is not written again')
})

test('a box that stops answering a command is stopped and started again, and the command says so', async () => {
  await boat.set('ag_boattest', 'running')
  writeFileSync(join(data, 'agent-conf/ag_boattest/box.json'), '{"env":{"API_SERVER_KEY":"k2"}}\n')
  const box = [...boxes.values()].find((each) => each.labels['openhut.agent'] === 'ag_boattest')!
  frozen = box.id
  calls.length = 0
  const run = await boat.exec({ id: 'ag_boattest', command: ['true'] })
  let output = ''
  run.stdout.on('data', (chunk: Buffer) => { output += chunk })
  assert.equal(await run.exit, -1)
  assert.match(output, new RegExp(FROZE.slice(0, 30)))
  assert.ok(calls.includes(`POST /sandboxes/${box.id}/stop`) && calls.includes(`POST /sandboxes/${box.id}/resume`), calls.join(', '))
  assert.equal(box.state, 'ready')
})

test('a file body goes to the box on stdin, never on the command line', async () => {
  commands.length = 0
  const body = 'A'.repeat(300_000)
  await boat.run({ spec, command: ['-c', 'cat > /x'], input: body })
  assert.equal(commands.at(-1)!.stdin, body)
  assert.ok(commands.at(-1)!.command.length < 1000)
})

test('an oversize disk is reported without a second start or stop, and unrelated failures pass through', async () => {
  await boat.set(spec.id, 'paused')
  calls.length = 0
  for (const code of ['type_too_small', 'resume_failed']) {
    refusal = { code, message: "This sandbox uses 78.7 GB of disk, which does not fit any available 'default' machine" }
    await assert.rejects(boat.run({ spec, command: ['true'] }), (error: Error) => error.constructor.name === 'DiskTooSmall')
  }
  refusal = { code: 'resume_failed', message: 'Machine unavailable' }
  await assert.rejects(boat.set(spec.id, 'running'), /Machine unavailable/)
  refusal = undefined
  assert.equal(calls.filter(call => call.endsWith('/resume')).length, 3)
  assert.equal(calls.filter(call => call.endsWith('/stop')).length, 0)
  await boat.set(spec.id, 'running')
})

test('running out of Boat starts is its own error, and few left is logged', async (t) => {
  await boat.set(spec.id, 'paused')
  const said = t.mock.method(console, 'error', () => {})
  refusal = { code: 'rate_limited', message: 'Too many starts', status: 429 }
  await assert.rejects(boat.set(spec.id, 'running'), (error: Error) => error.constructor.name === 'NoStartsLeft')
  refusal = undefined
  const logged = () => said.mock.calls.map((each) => String(each.arguments[0]))
  assert.equal(logged().length, 1)
  assert.match(logged()[0]!, /^boat starts refused/)
  await boat.set(spec.id, 'running')
  assert.equal(logged().length, 1, 'plenty left says nothing, however few API requests remain')
  await boat.set(spec.id, 'paused')
  startsLeft = 10
  await boat.set(spec.id, 'running')
  startsLeft = 200
  assert.equal(logged().length, 2)
  assert.match(logged()[1]!, /^boat starts low: .*"starts-hour";r=10/)
})

test('costs are per bot; removing deletes the box', async () => {
  const cost = async () => { const { box, ...meter } = await boat.cost!('ag_boattest'); assert.ok(box); return meter }
  assert.deepEqual(await cost(), { usd: 0.25, seconds: 600 })
  meter = { ...meter, billingMultiplier: 2 }
  assert.deepEqual(await cost(), { usd: 0.25, seconds: 150 })
  meter = { ...meter, billingMultiplier: 0 }
  assert.deepEqual(await cost(), { usd: 0.25 })
  await boat.remove('ag_boattest')
  assert.equal(boxes.size, 0)
})
