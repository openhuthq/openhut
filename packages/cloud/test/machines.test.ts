import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { advance, bareOrg, clock, person, release, useFakes } from './kit.ts'
import { BoatError } from '../src/boat.ts'
import { InstallError } from '../src/install.ts'
import { sync } from '../src/sync.ts'
import { config, MINUTE, rules } from '../src/config.ts'
import { db } from '../src/db.ts'
import { ledger } from '../src/ledger.ts'
import { CONFIGURE, machineOf, machines, move, NEXT, orgAddress, reconcileState } from '../src/machines.ts'
import { orgs } from '../src/orgs.ts'

const fakes = useFakes()
await release('v1', new Date('2026-11-01T00:00:00Z'))
await release('v2', new Date('2026-12-01T00:00:00Z'))
const state = async (org: string) => (await machineOf(org))!.state

async function awakeOrg() {
  const owner = await person()
  const made = await orgs.create({ person: owner.id, slug: `t-${Math.random().toString(36).slice(2, 8)}`, name: 'Acme' })
  await machines.create(made.id)
  await machines.step(made.id)
  return { owner, org: made.id }
}

test('the state machine only allows its own moves', async () => {
  assert.deepEqual(NEXT.asleep, ['waking'])
  const owner = await person()
  const org = await bareOrg({ owner: owner.id })
  await assert.rejects(move({ org, from: 'asleep', to: 'awake' }))
  assert.equal(await move({ org, from: 'awake', to: 'pausing' }), false)
  assert.equal(await move({ org, from: 'asleep', to: 'waking' }), true)
})

test('creating inserts the machine first, then starts a tagged Boat machine from the newest release', async () => {
  const owner = await person()
  const made = await orgs.create({ person: owner.id, slug: 'acme-create', name: 'Acme' })
  await machines.create(made.id)
  const machine = (await machineOf(made.id))!
  assert.equal(machine.state, 'waking')
  const box = fakes.boat.boxes.get(machine.box_id!)! as { labels?: Record<string, string>; env: Record<string, string> }
  assert.deepEqual(box.labels, { 'openhut-env': 'dev', 'openhut-org': 'acme-create' })
  assert.deepEqual(Object.keys(box.env).sort(), ['AUTH_ISSUER', 'CLOUD_BOOTSTRAP_SHA256', 'CLOUD_PROXY_SECRET_SHA256', 'CLOUD_URL', 'OPENHUT_BIND', 'OPENHUT_PROXY_SECRET', 'OPENROUTER_LABEL', 'OWNER_EMAIL', 'PUBLIC_URL', 'UPDATES'])
  assert.equal(box.env.PUBLIC_URL, orgAddress('acme-create'))
  assert.equal(box.env.UPDATES, 'managed')
  assert.equal(box.env.AUTH_ISSUER, config.url)
  assert.equal(box.env.CLOUD_URL, config.url)
  assert.match(box.env.CLOUD_PROXY_SECRET_SHA256 ?? '', /^[0-9a-f]{64}$/)
  assert.ok(fakes.boat.calls.includes('create openhut-v2'))
  assert.equal(await ledger.balance(owner.id), 5_000_000 - 50_000)
})

test('a new machine gets its Cloud settings once, by one root command whose values are in env and never logged', async () => {
  const logged: string[] = []
  const originals = { log: console.log, error: console.error, warn: console.warn, info: console.info }
  for (const name of ['log', 'error', 'warn', 'info'] as const) console[name] = (...args: unknown[]) => { logged.push(args.map(String).join(' ')) }
  try {
    const before = fakes.boat.runs.length
    const { org } = await awakeOrg()
    const machine = (await machineOf(org))!
    assert.equal(machine.state, 'awake')
    assert.equal(fakes.boat.runs.length, before + 1)
    const run = fakes.boat.runs.at(-1)!
    assert.equal(run.box, machine.box_id)
    assert.equal(run.command, CONFIGURE)
    assert.match(CONFIGURE, /configure\.sh 8787; fi; exec sh \/opt\/openhut-cloud\/install\.sh proxy 8787$/)
    assert.equal(run.env.PUBLIC_URL, orgAddress(machine.slug))
    assert.equal(run.env.OPENHUT_BIND, '0.0.0.0')
    assert.deepEqual([run.env.UPDATES, run.env.CLOUD_URL, run.env.AUTH_ISSUER], ['managed', config.url, config.url])
    assert.match(run.env.CLOUD_PROXY_SECRET_SHA256!, /^[0-9a-f]{64}$/)
    assert.match(run.env.CLOUD_BOOTSTRAP_SHA256!, /^[0-9a-f]{64}$/)
    assert.ok(run.env.OWNER_EMAIL)
    await machines.step(org)
    advance(11 * MINUTE)
    await machines.step(org)
    assert.equal(await state(org), 'asleep')
    await machines.wake({ org, reason: 'member' })
    await machines.step(org)
    assert.equal(fakes.boat.runs.length, before + 1)

    const second = await orgs.create({ person: (await person()).id, slug: `t-${Math.random().toString(36).slice(2, 8)}`, name: 'Broken' })

    await machines.create(second.id)
    fakes.boat.exitCode.value = 3
    await machines.step(second.id)
    fakes.boat.exitCode.value = 0
    assert.equal(await state(second.id), 'asleep')
    assert.equal((await machineOf(second.id))!.wake_error, 'configure_failed')
    const secrets = fakes.boat.runs.slice(before).flatMap((each) => [each.env.CLOUD_PROXY_SECRET_SHA256!, each.env.OPENHUT_PROXY_SECRET!, each.env.CLOUD_BOOTSTRAP_SHA256!])
    const seen = [...logged, ...fakes.alerts, ...fakes.boat.calls].join('\n')
    for (const secret of secrets) assert.ok(!seen.includes(secret), 'a Cloud setting was logged')
    assert.match(fakes.alerts.at(-1)!, /couldn't take its Cloud settings \(exit 3\)/)
  } finally {
    Object.assign(console, originals)
  }
})

test('Try again on a machine that never got ready remakes it from a newer release; a machine that was ready once is never remade', async () => {
  const owner = await person()
  fakes.boat.exitCode.value = 3
  const broken = await orgs.create({ person: owner.id, slug: `t-${Math.random().toString(36).slice(2, 8)}`, name: 'Broken' })
  await machines.create(broken.id)
  await machines.step(broken.id)
  fakes.boat.exitCode.value = 0
  const old = (await machineOf(broken.id))!
  assert.deepEqual([old.state, old.wake_error, old.made_from, old.ever_ready], ['asleep', 'configure_failed', 'v2', false])
  const { org: healthy } = await awakeOrg()
  await machines.step(healthy)
  advance(11 * MINUTE)
  await machines.step(healthy)
  assert.equal(await state(healthy), 'asleep')
  const kept = (await machineOf(healthy))!.box_id

  advance(MINUTE)
  await release('v9', clock.now)
  assert.equal(await machines.wake({ org: broken.id, reason: 'member' }), 'waking')
  const fresh = (await machineOf(broken.id))!
  assert.notEqual(fresh.box_id, old.box_id)
  assert.ok(fakes.boat.calls.includes(`remove ${old.box_id}`))
  assert.ok(!fakes.boat.boxes.has(old.box_id!))
  assert.deepEqual([fresh.made_from, fresh.configured, fresh.configure_pid, fresh.wake_error], ['v9', false, null, null])
  assert.ok(fakes.boat.calls.includes('create openhut-v9'))
  await machines.step(broken.id)
  assert.deepEqual([await state(broken.id), (await machineOf(broken.id))!.ever_ready], ['awake', true])

  await machines.wake({ org: healthy, reason: 'member' })
  assert.equal((await machineOf(healthy))!.box_id, kept)
  assert.ok(!fakes.boat.calls.includes(`remove ${kept}`))
  await db.deleteFrom('release').where('version', '=', 'v9').execute()
})

test('a woken install that answers becomes awake and gets its key and admin token pushed, not put in env', async () => {
  const { org } = await awakeOrg()
  assert.equal(await state(org), 'awake')
  const pushed = fakes.install.state.bootstraps.at(-1) as { openrouterKey: string; adminToken: string; bootstrap: string }
  assert.match(pushed.openrouterKey, /^sk-or-/)
  const row = await db.selectFrom('org').selectAll().where('id', '=', org).executeTakeFirstOrThrow()
  assert.ok(row.key_hash && fakes.openrouter.keys.has(row.key_hash))
  assert.equal((await orgs.byToken(pushed.adminToken))?.id, org)
})

test('a woken install gets OpenHut\'s GitHub App and Google client, so people connect without making their own', async () => {
  const before = { githubApp: config.githubApp, id: config.googleClientId, secret: config.googleClientSecret }
  Object.assign(config, { githubApp: { id: 7, slug: 'openhut' }, googleClientId: 'client-id', googleClientSecret: 'client-secret' })
  fakes.install.state.secrets.length = 0
  await awakeOrg()
  assert.deepEqual(fakes.install.state.secrets.at(-1), { githubApp: { id: 7, slug: 'openhut' }, googleClient: { id: 'client-id', secret: 'client-secret' } })
  Object.assign(config, { githubApp: before.githubApp, googleClientId: before.id, googleClientSecret: before.secret })
})

test('only one wake is in flight', async () => {
  const owner = await person()
  const box = (await fakes.boat.boat.create({ from: 'x', labels: {}, env: {}, key: randomUUID() })).id
  const org = await bareOrg({ owner: owner.id, box })
  const before = fakes.boat.calls.filter((call) => call === `resume ${box}`).length
  const results = await Promise.all([machines.wake({ org, reason: 'member' }), machines.wake({ org, reason: 'member' }), machines.wake({ org, reason: 'webhook' })])
  assert.equal(fakes.boat.calls.filter((call) => call === `resume ${box}`).length - before, 1)
  assert.ok(results.every((each) => each === 'waking'))
})

test('a machine that doesn’t answer in 90 s goes back to sleep with an error and an alert', async () => {
  const owner = await person()
  const box = (await fakes.boat.boat.create({ from: 'x', labels: {}, env: {}, key: randomUUID() })).id
  const org = await bareOrg({ owner: owner.id, box })
  await machines.wake({ org, reason: 'member' })
  fakes.install.state.healthy = false
  advance(91_000)
  await machines.step(org)
  fakes.install.state.healthy = true
  const machine = (await machineOf(org))!
  assert.equal(machine.state, 'asleep')
  assert.equal(machine.wake_error, 'not_answering')
  assert.match(fakes.alerts.at(-1)!, /didn't answer/)
})

test('after 10 idle minutes it flushes and pauses, and keeps a daily snapshot', async () => {
  const { org } = await awakeOrg()
  const flushes = fakes.install.state.flushes
  await machines.step(org)
  advance(9 * MINUTE)
  await machines.step(org)
  assert.equal(await state(org), 'awake')
  advance(MINUTE)
  await machines.step(org)
  assert.equal(await state(org), 'asleep')
  assert.equal(fakes.install.state.flushes, flushes + 1)
  assert.ok(fakes.boat.calls.some((call) => call.startsWith('save dev-')))
})

test('one nightly snapshot is kept: the older one goes once the new one is ready, never while it is still saving', async () => {
  const { org } = await awakeOrg()
  const slug = (await machineOf(org))!.slug
  const prefix = `dev-${slug}-`
  const mine = () => fakes.boat.saved.filter((each) => each.name.startsWith(prefix))
  await machines.step(org)
  assert.equal(mine().length, 1)
  advance(25 * 60 * MINUTE)
  const machine = (await machineOf(org))!
  fakes.boat.saveStatus.value = 'saving'
  await machines.snapshot({ org, slug, box: machine.box_id!, last: machine.snapshot_at })
  fakes.boat.saveStatus.value = 'ready'
  const fresh = mine().at(-1)!
  assert.equal(mine().length, 2)
  await machines.sweep()
  assert.equal(mine().length, 2)
  fresh.status = 'ready'
  await machines.sweep()
  assert.deepEqual(mine().map((each) => each.name), [fresh.name])
})

test('a busy install stays awake, and a turn resets the idle clock', async () => {
  const { org } = await awakeOrg()
  await machines.step(org)
  advance(6 * MINUTE)
  fakes.install.state.idle = false
  await machines.step(org)
  fakes.install.state.idle = true
  advance(6 * MINUTE)
  await machines.step(org)
  assert.equal(await state(org), 'awake')
})

test('past 50 starts a day the machine stays awake', async () => {
  const { org } = await awakeOrg()
  await db.updateTable('machine').set({ starts: 50, starts_on: clock.now.toISOString().slice(0, 10) }).where('org_id', '=', org).execute()
  await machines.step(org)
  advance(11 * MINUTE)
  await machines.step(org)
  assert.equal(await state(org), 'awake')
})

test('an install behind the newest release updates only while idle, then pauses', async () => {
  const { org } = await awakeOrg()
  await release('v3', clock.now)
  await machines.step(org)
  advance(11 * MINUTE)
  await machines.step(org)
  assert.equal(await state(org), 'updating')
  assert.deepEqual(fakes.install.state.updates.at(-1), 'v3')
  fakes.install.state.version = 'v3'
  await machines.step(org)
  assert.equal(await state(org), 'awake')
  await machines.step(org)
  assert.equal(await state(org), 'asleep')
  await db.deleteFrom('release').where('version', '=', 'v3').execute()
  fakes.install.state.version = 'v2'
})

test('an install already on the release pauses without updating; one that refuses it raises an alert and still pauses', async () => {
  for (const answer of ['current', new InstallError(409, 'The install answered 409 to POST /api/cloud/update.')] as const) {
    const { org } = await awakeOrg()
    await release('v3', clock.now)
    fakes.install.state.updateAnswer = answer
    await machines.step(org)
    advance(11 * MINUTE)
    await machines.step(org)
    assert.equal(fakes.install.state.updates.at(-1), 'v3')
    assert.equal(await state(org), 'asleep')
    assert.equal((await machineOf(org))!.version, answer === 'current' ? 'v3' : 'v2')
    if (answer !== 'current') assert.match(fakes.alerts.at(-1)!, /refused the update to v3/)
    await db.deleteFrom('release').where('version', '=', 'v3').execute()
  }
  fakes.install.state.updateAnswer = 'started'
})

test('an install that was already bootstrapped answers 403: the key is deleted, the bootstrap is not retried, ops are told', async () => {
  fakes.install.state.bootstrapError = new InstallError(403, 'The install answered 403 to POST /api/cloud/bootstrap.')
  const { org } = await awakeOrg()
  fakes.install.state.bootstrapError = undefined
  const row = await db.selectFrom('machine').innerJoin('org', 'org.id', 'machine.org_id').select(['machine.bootstrap_sealed', 'org.key_hash']).where('org_id', '=', org).executeTakeFirstOrThrow()
  assert.equal(row.bootstrap_sealed, null)
  assert.equal(row.key_hash, null)
  assert.match(fakes.alerts.at(-1)!, /already bootstrapped/)
  const before = fakes.install.state.bootstraps.length
  await machines.step(org)
  assert.equal(fakes.install.state.bootstraps.length, before)
})

test('a turn\'s usd only feeds the per-agent breakdown; the balance comes from the key\'s usage, counted once', async () => {
  const { owner, org } = await awakeOrg()
  const hash = (await db.selectFrom('org').select('key_hash').where('id', '=', org).executeTakeFirstOrThrow()).key_hash!
  const start = await ledger.balance(owner.id)
  fakes.openrouter.keys.get(hash)!.usage = 0.3
  await sync.turnEnded({ org, agent: { id: 'a1', name: 'Digest' }, usd: 0.3 })
  await sync.turnEnded({ org, agent: { id: 'a1', name: 'Digest' } })
  await sync.all()
  assert.equal(await ledger.balance(owner.id), start - 300_000)
  const statement = await ledger.statement({ person: owner.id, now: clock.now })
  const agent = statement.orgs.find((each) => each.id === org)!.agents[0]!
  assert.deepEqual([agent.micros, agent.turns], [300_000, 2])
})

test('a sleeping machine wakes a minute before its next routine', async () => {
  const { org } = await awakeOrg()
  fakes.install.state.nextRoutineAt = new Date(clock.now.getTime() + 30 * MINUTE).toISOString()
  await machines.step(org)
  advance(11 * MINUTE)
  await machines.step(org)
  fakes.install.state.nextRoutineAt = null
  assert.equal(await state(org), 'asleep')
  advance(10 * MINUTE)
  await machines.step(org)
  assert.equal(await state(org), 'asleep')
  advance(9 * MINUTE + 1_000)
  await machines.step(org)
  assert.equal(await state(org), 'waking')
})

test('a reclaimed machine is restored from its newest snapshot', async () => {
  const { org } = await awakeOrg()
  await machines.step(org)
  advance(11 * MINUTE)
  await machines.step(org)
  const old = (await machineOf(org))!.box_id
  fakes.boat.failNext(new BoatError({ status: 409, code: 'snapshot_data_expired', message: 'gone' }))
  assert.equal(await machines.wake({ org, reason: 'member' }), 'waking')
  const restored = (await machineOf(org))!
  assert.notEqual(restored.box_id, old)
  const env = fakes.boat.boxes.get(restored.box_id!)!.env!
  assert.equal(env.PUBLIC_URL, orgAddress(restored.slug))
  assert.equal(env.UPDATES, 'managed')
  assert.equal(env.CLOUD_URL, config.url)
  assert.equal(env.CLOUD_BOOTSTRAP_SHA256, undefined)
})

test('a failed first start stops its box, boot never marks it awake, and Try again always acts', async () => {
  const owner = await person()
  const made = await orgs.create({ person: owner.id, slug: `t-${Math.random().toString(36).slice(2, 8)}`, name: 'Stuck' })
  await machines.create(made.id)
  fakes.install.state.healthy = false
  await machines.step(made.id)
  advance(2 * MINUTE)
  await machines.step(made.id)
  fakes.install.state.healthy = true
  const failed = (await machineOf(made.id))!
  assert.deepEqual([failed.state, failed.wake_error], ['asleep', 'not_answering'])
  assert.ok(fakes.boat.calls.includes(`stop ${failed.box_id}`))
  fakes.boat.boxes.get(failed.box_id!)!.state = 'running'
  await db.updateTable('machine').set({ state: 'awake' }).where('org_id', '=', made.id).execute()
  await machines.reconcile()
  assert.equal(await state(made.id), 'asleep')
  fakes.boat.boxes.get(failed.box_id!)!.state = 'running'
  await db.updateTable('machine').set({ state: 'awake' }).where('org_id', '=', made.id).execute()
  assert.equal(await machines.wake({ org: made.id, reason: 'member' }), 'waking')
  await machines.step(made.id)
  assert.equal(await state(made.id), 'awake')
})

test('at boot the DB follows Boat', () => {
  const healthy = true
  assert.equal(reconcileState({ ours: 'awake', boat: 'archived', healthy }), 'asleep')
  assert.equal(reconcileState({ ours: 'pausing', boat: 'archiving', healthy }), 'asleep')
  assert.equal(reconcileState({ ours: 'asleep', boat: 'running', healthy }), 'awake')
  assert.equal(reconcileState({ ours: 'waking', boat: 'ready', healthy }), 'waking')
  assert.equal(reconcileState({ ours: 'awake', boat: null, healthy }), 'asleep')
  assert.equal(reconcileState({ ours: 'asleep', boat: 'running', healthy: false }), 'asleep')
  assert.equal(reconcileState({ ours: 'awake', boat: 'running', healthy: false }), 'asleep')
  assert.equal(reconcileState({ ours: 'waking', boat: 'running', healthy: false }), 'waking')
})

test('the sweep deletes only old machines of its own environment that the DB doesn’t know', async () => {
  const mine = await fakes.boat.boat.create({ from: 'x', labels: { 'openhut-env': 'dev', 'openhut-org': 'ghost' }, env: {}, key: randomUUID() })
  const young = await fakes.boat.boat.create({ from: 'x', labels: { 'openhut-env': 'dev', 'openhut-org': 'new' }, env: {}, key: randomUUID() })
  const theirs = await fakes.boat.boat.create({ from: 'x', labels: { 'openhut-env': 'prod', 'openhut-org': 'ghost' }, env: {}, key: randomUUID() })
  fakes.boat.boxes.get(young.id)!.createdAt = new Date(clock.now.getTime() + 20 * MINUTE).toISOString()
  advance(16 * MINUTE)
  const { org } = await awakeOrg()
  await machines.sweep()
  assert.ok(!fakes.boat.boxes.has(mine.id))
  assert.ok(fakes.boat.boxes.has(young.id))
  assert.ok(fakes.boat.boxes.has(theirs.id))
  assert.ok(fakes.boat.boxes.has((await machineOf(org))!.box_id!))
})

test('a new organization drives itself to ready right away, with its key made while the computer starts', async () => {
  rules.driveEveryMs = 5
  try {
    const before = fakes.openrouter.keys.size
    const made = await orgs.create({ person: (await person()).id, slug: `t-${Math.random().toString(36).slice(2, 8)}`, name: 'Quick' })
    await machines.create(made.id)
    for (let i = 0; i < 200 && (await state(made.id)) !== 'awake'; i++) await new Promise((done) => setTimeout(done, 10))
    const machine = (await machineOf(made.id))!
    assert.equal(machine.state, 'awake')
    assert.equal(machine.provisioned, true)
    assert.equal(fakes.openrouter.keys.size, before + 1)
    assert.equal([...fakes.openrouter.keys.values()].at(-1)!.name, `openhut:${config.env}:${made.slug}`)
  } finally {
    rules.driveEveryMs = 0
  }
})
