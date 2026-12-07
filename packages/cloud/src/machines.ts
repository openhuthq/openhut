import { sql } from 'kysely'
import { BoatError, DOWN, UP } from './boat.ts'
import { config, rules } from './config.ts'
import { db, record, type MachineState } from './db.ts'
import { deps } from './deps.ts'
import { InstallError, targetOf, type Target } from './install.ts'
import { ledger } from './ledger.ts'
import { random, seal, sha256, unseal } from './secrets.ts'

export const NEXT: Record<MachineState, MachineState[]> = {
  asleep: ['waking'],
  waking: ['awake', 'updating', 'asleep'],
  awake: ['pausing', 'updating'],
  pausing: ['asleep', 'awake', 'updating'],
  updating: ['awake', 'asleep'],
}

export type WakeReason = 'member' | 'webhook' | 'routine' | 'export'
type Machine = Awaited<ReturnType<typeof machineOf>>

const day = (now: Date) => now.toISOString().slice(0, 10)
export const startsToday = (machine: { starts_on: string | null; starts: number }, now: Date) => machine.starts_on === day(now) ? machine.starts : 0
export const CONFIGURE = `if [ -f /opt/openhut-cloud/configure.sh ]; then exec sh /opt/openhut-cloud/configure.sh ${config.installPort}; fi; exec sh /opt/openhut-cloud/install.sh proxy ${config.installPort}`
const driving = new Set<string>()
const stepping = new Set<string>()
const premade = new Map<string, Promise<{ key: string; hash: string }>>()
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))
const keyName = (slug: string) => `openhut:${config.env}:${slug}`
export const orgAddress = (slug: string) => `${config.url}/${slug}`

export function machineOf(org: string) {
  return db.selectFrom('machine').innerJoin('org', 'org.id', 'machine.org_id')
    .select(['machine.org_id', 'machine.box_id', 'machine.url', 'machine.state', 'machine.state_at', 'machine.idle_since', 'machine.next_routine_at',
      'machine.last_turn_at', 'machine.wake_error', 'machine.starts_on', 'machine.starts', 'machine.version', 'machine.snapshot_at', 'machine.provisioned',
      'machine.bootstrap_sealed', 'machine.configured', 'machine.configure_pid', 'machine.made_from', 'machine.ever_ready', 'org.slug', 'org.owner_id', 'org.disabled', 'org.deleted_at', 'org.key_hash'])
    .where('machine.org_id', '=', org).executeTakeFirst()
}

export async function move({ org, from, to, set = {} }: { org: string; from: MachineState; to: MachineState; set?: Record<string, unknown> }): Promise<boolean> {
  if (!NEXT[from].includes(to)) throw new Error(`A machine can't go from ${from} to ${to}.`)
  const moved = await db.updateTable('machine').set({ ...set, state: to, state_at: deps.now() }).where('org_id', '=', org).where('state', '=', from).executeTakeFirst()
  return Number(moved.numUpdatedRows) === 1
}

export function reconcileState({ ours, boat, healthy }: { ours: MachineState; boat: string | null; healthy: boolean }): MachineState {
  if (boat === null || DOWN.includes(boat)) return 'asleep'
  if (!healthy) return ours === 'waking' ? 'waking' : 'asleep'
  if (UP.includes(boat) && ours === 'asleep') return 'awake'
  if (UP.includes(boat) && ours === 'pausing') return 'awake'
  return ours
}

const attemptKey = ({ slug, from }: { slug: string; from: string }) => `${config.env}:${slug}:${from}:${random().slice(0, 12)}`

async function stopQuietly(box: string): Promise<void> {
  await deps.boat.stop(box).catch((error: unknown) => console.error('stopping a failed machine failed', box, error instanceof Error ? error.message : error))
}

async function latestRelease() {
  return db.selectFrom('release').selectAll().orderBy('at', 'desc').limit(1).executeTakeFirst()
}

async function releasesBehind(version: string | null): Promise<number> {
  const mine = version ? await db.selectFrom('release').select('at').where('version', '=', version).executeTakeFirst() : undefined
  const newer = db.selectFrom('release').select(sql<string>`count(*)`.as('n'))
  const row = await (mine ? newer.where('at', '>', mine.at) : newer).executeTakeFirstOrThrow()
  return Number(row.n)
}

async function countStart(machine: { org_id: string; starts_on: string | null; starts: number }): Promise<void> {
  const now = deps.now()
  const starts = startsToday(machine, now) + 1
  await db.updateTable('machine').set({ starts_on: day(now), starts }).where('org_id', '=', machine.org_id).execute()
  await ledger.charge({ org: machine.org_id, kind: 'computer', micros: rules.startMicros, note: 'Start', idem: `start:${machine.org_id}:${day(now)}:${starts}` })
}

async function boatFailed({ org, error, what }: { org: string; error: unknown; what: string }): Promise<void> {
  await record({ kind: 'boat_error', org })
  await deps.alert(`Boat failed to ${what} ${org}: ${error instanceof Error ? error.message : String(error)}`)
}

async function startUpdate({ slug, target, version }: { slug: string; target: Target; version: string }): Promise<'started' | 'current' | 'refused'> {
  try {
    return (await deps.install.update(target, { version })).status === 'current' ? 'current' : 'started'
  } catch (error) {
    await deps.alert(`${slug} refused the update to ${version}: ${error instanceof Error ? error.message : String(error)}`)
    return 'refused'
  }
}

export function machineEnv({ slug, secret }: { slug: string; secret: string }): Record<string, string> {
  return {
    OPENHUT_BIND: '0.0.0.0', PUBLIC_URL: orgAddress(slug), AUTH_ISSUER: config.url, CLOUD_URL: config.url, UPDATES: 'managed', OPENROUTER_LABEL: 'OpenHut credits',
    CLOUD_PROXY_SECRET_SHA256: sha256(secret), OPENHUT_PROXY_SECRET: sha256(secret),
  }
}

async function configure(machine: NonNullable<Machine>): Promise<boolean> {
  const org = machine.org_id
  let pid = machine.configure_pid
  if (!pid) {
    if (!UP.includes((await deps.boat.get(machine.box_id!))?.state ?? '')) return false
    const row = await db.selectFrom('machine').innerJoin('org', 'org.id', 'machine.org_id').innerJoin('person', 'person.id', 'org.owner_id')
      .select(['machine.secret_sealed', 'machine.bootstrap_sealed', 'person.email']).where('machine.org_id', '=', org).executeTakeFirstOrThrow()
    const env = { ...machineEnv({ slug: machine.slug, secret: unseal(row.secret_sealed) }), OWNER_EMAIL: row.email, ...row.bootstrap_sealed && { CLOUD_BOOTSTRAP_SHA256: sha256(unseal(row.bootstrap_sealed)) } }
    pid = await deps.boat.start({ box: machine.box_id!, command: CONFIGURE, env })
    await db.updateTable('machine').set({ configure_pid: pid }).where('org_id', '=', org).execute()
  }
  const status = await deps.boat.status({ box: machine.box_id!, pid })
  if (status.running) return false
  if (status.exitCode === 0) {
    await db.updateTable('machine').set({ configured: true, configure_pid: null, state_at: deps.now() }).where('org_id', '=', org).execute()
    return true
  }
  await move({ org, from: 'waking', to: 'asleep', set: { configure_pid: null, wake_error: 'configure_failed' } })
  await stopQuietly(machine.box_id!)
  await deps.alert(`${machine.slug}'s install couldn't take its Cloud settings (exit ${status.exitCode}). See the Boat command history of ${machine.box_id}.`)
  return false
}

async function pruneSnapshots(prefix: string): Promise<void> {
  const ready = (await deps.boat.saved(prefix)).filter((each) => each.status === 'ready' && /^\d{12}$/.test(each.name.slice(prefix.length)))
  for (const old of ready.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(rules.keepSnapshots)) await deps.boat.unsave(old.name)
}

async function stale(machine: NonNullable<Machine>): Promise<boolean> {
  if (machine.ever_ready) return false
  const latest = await latestRelease()
  if (!latest || latest.version === machine.made_from) return false
  const mine = machine.made_from ? await db.selectFrom('release').select('at').where('version', '=', machine.made_from).executeTakeFirst() : undefined
  return !mine || latest.at > mine.at
}

export const machines = {
  async create(org: string): Promise<void> {
    const row = await db.selectFrom('machine').innerJoin('org', 'org.id', 'machine.org_id').innerJoin('person', 'person.id', 'org.owner_id')
      .select(['machine.box_id', 'machine.secret_sealed', 'machine.bootstrap_sealed', 'machine.starts_on', 'machine.starts', 'org.slug', 'person.email'])
      .where('machine.org_id', '=', org).executeTakeFirstOrThrow()
    if (row.box_id) return
    try {
      const release = await latestRelease()
      if (!release) throw new Error('there is no release to start a machine from; insert one into the release table')
      const box = await deps.boat.create({
        from: release.snapshot, key: attemptKey({ slug: row.slug, from: release.snapshot }),
        labels: { 'openhut-env': config.env, 'openhut-org': row.slug },
        env: { ...machineEnv({ slug: row.slug, secret: unseal(row.secret_sealed) }), OWNER_EMAIL: row.email, CLOUD_BOOTSTRAP_SHA256: sha256(unseal(row.bootstrap_sealed!)) },
      })
      await db.updateTable('machine').set({ box_id: box.id, url: box.url, version: release.version, made_from: release.version, state_at: deps.now(), configured: false, configure_pid: null }).where('org_id', '=', org).execute()
      await countStart({ org_id: org, starts_on: row.starts_on, starts: row.starts })
      machines.kick(org)
    } catch (error) {
      await db.updateTable('machine').set({ state: 'asleep', wake_error: 'create_failed' }).where('org_id', '=', org).execute()
      await boatFailed({ org, error, what: 'create a machine for' })
    }
  },

  async wake({ org, reason }: { org: string; reason: WakeReason }): Promise<MachineState | null> {
    const machine = await machineOf(org)
    if (!machine || machine.deleted_at) return null
    if (machine.wake_error && machine.state !== 'asleep') {
      await db.updateTable('machine').set({ state: 'asleep', state_at: deps.now() }).where('org_id', '=', org).where('state', '=', machine.state).execute()
      if (machine.box_id) await stopQuietly(machine.box_id)
      return machines.wake({ org, reason })
    }
    if (machine.state !== 'asleep') return machine.state
    if (machine.box_id && await stale(machine)) {
      await deps.boat.remove(machine.box_id).catch((error: unknown) => { if (!(error instanceof BoatError && error.status === 404)) throw error })
      await db.updateTable('machine').set({ box_id: null, url: null, configured: false, configure_pid: null, wake_error: null, made_from: null })
        .where('org_id', '=', org).where('state', '=', 'asleep').where('ever_ready', '=', false).execute()
      return machines.wake({ org, reason })
    }
    if (!machine.box_id) {
      if (!(await move({ org, from: 'asleep', to: 'waking', set: { wake_error: null } }))) return (await machineOf(org))?.state ?? null
      await machines.create(org)
      return (await machineOf(org))?.state ?? null
    }
    if (reason !== 'export' && (machine.disabled || (await ledger.balance(machine.owner_id)) <= 0)) return 'asleep'
    if (!(await move({ org, from: 'asleep', to: 'waking', set: { wake_error: null, idle_since: null } }))) return (await machineOf(org))?.state ?? null
    try {
      await deps.boat.resume(machine.box_id)
    } catch (error) {
      if (error instanceof BoatError && error.code === 'snapshot_data_expired') return machines.restore(machine)
      await move({ org, from: 'waking', to: 'asleep', set: { wake_error: 'boat' } })
      await boatFailed({ org, error, what: 'wake' })
      return 'asleep'
    }
    await countStart(machine)
    await record({ kind: `wake_${reason}`, org })
    machines.kick(org)
    return 'waking'
  },

  async restore(machine: NonNullable<Machine>): Promise<MachineState> {
    const [latest] = (await deps.boat.saved(`${config.env}-${machine.slug}-`)).filter((each) => each.status === 'ready').sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    if (!latest) {
      await move({ org: machine.org_id, from: 'waking', to: 'asleep', set: { wake_error: 'no_snapshot' } })
      await deps.alert(`${machine.slug}'s machine was reclaimed by Boat and has no saved snapshot to restore.`)
      return 'asleep'
    }
    const secret = unseal((await db.selectFrom('machine').select('secret_sealed').where('org_id', '=', machine.org_id).executeTakeFirstOrThrow()).secret_sealed)
    const box = await deps.boat.create({ from: latest.name, key: attemptKey({ slug: machine.slug, from: latest.name }), labels: { 'openhut-env': config.env, 'openhut-org': machine.slug }, env: machineEnv({ slug: machine.slug, secret }) })
    await db.updateTable('machine').set({ box_id: box.id, url: box.url, booked_computer: 0 }).where('org_id', '=', machine.org_id).execute()
    await countStart(machine)
    machines.kick(machine.org_id)
    return 'waking'
  },

  kick(org: string): void {
    if (rules.driveEveryMs > 0) void machines.drive(org)
  },

  async drive(org: string): Promise<void> {
    if (driving.has(org)) return
    driving.add(org)
    const until = Date.now() + rules.driveForMs
    try {
      const first = await machineOf(org)
      if (first && !first.provisioned && first.bootstrap_sealed && !premade.has(org)) {
        const key = deps.openrouter.create({ name: keyName(first.slug), limit: 0 })
        key.catch(() => undefined)
        premade.set(org, key)
      }
      while (Date.now() < until) {
        await machines.step(org).catch((error: unknown) => console.error('machine step failed', org, error instanceof Error ? error.message : error))
        if ((await machineOf(org))?.state !== 'waking') break
        await sleep(rules.driveEveryMs)
      }
    } finally {
      driving.delete(org)
      const unused = premade.get(org)
      premade.delete(org)
      if (unused) await unused.then((key) => deps.openrouter.remove(key.hash)).catch(() => undefined)
    }
  },

  async provision(org: string): Promise<void> {
    const row = await db.selectFrom('machine').innerJoin('org', 'org.id', 'machine.org_id').select(['machine.bootstrap_sealed', 'org.slug', 'org.key_hash'])
      .where('machine.org_id', '=', org).executeTakeFirstOrThrow()
    const target = await targetOf(org)
    if (!target || !row.bootstrap_sealed) return
    const pending = premade.get(org)
    premade.delete(org)
    const key = await (pending ?? deps.openrouter.create({ name: keyName(row.slug), limit: 0 }))
    const adminToken = random()
    try {
      await deps.install.bootstrap(target, { bootstrap: unseal(row.bootstrap_sealed), adminToken, openrouterKey: key.key, openrouterLabel: 'OpenHut credits' })
    } catch (error) {
      await deps.openrouter.remove(key.hash)
      if (!(error instanceof InstallError && error.status === 403)) throw error
      await db.updateTable('machine').set({ bootstrap_sealed: null }).where('org_id', '=', org).execute()
      await deps.alert(`${row.slug}'s install refused its bootstrap: it was already bootstrapped, so the control plane has no admin token for it.`)
      return
    }
    await db.updateTable('org').set({ key_hash: key.hash, admin_token_sealed: seal(adminToken), admin_token_hash: sha256(adminToken) }).where('id', '=', org).execute()
    await db.updateTable('machine').set({ provisioned: true, bootstrap_sealed: null, booked_ai: 0 }).where('org_id', '=', org).execute()
  },

  async shareApps(org: string): Promise<void> {
    const { githubApp, googleClientId: id, googleClientSecret: secret } = config
    const apps = { ...githubApp && { githubApp }, ...id && secret && { googleClient: { id, secret } } }
    const target = await targetOf(org)
    if (!target?.token || !Object.keys(apps).length) return
    await deps.install.secrets(target, apps).catch((error: unknown) => console.error('apps not shared', org, error instanceof Error ? error.message : error))
  },

  async rotate(org: string): Promise<void> {
    const row = await db.selectFrom('org').select(['slug', 'key_hash']).where('id', '=', org).executeTakeFirstOrThrow()
    const target = await targetOf(org)
    if (!target) throw new Error(`${row.slug} has no machine to rotate.`)
    const key = await deps.openrouter.create({ name: `openhut:${config.env}:${row.slug}`, limit: 0 })
    const adminToken = random()
    await deps.install.secrets(target, { adminToken, openrouterKey: key.key })
    if (row.key_hash) await ledger.book({ org, kind: 'ai', source: row.key_hash, cumulative: Math.round((await deps.openrouter.get(row.key_hash)).usage * 1_000_000) })
    await db.updateTable('org').set({ key_hash: key.hash, admin_token_sealed: seal(adminToken), admin_token_hash: sha256(adminToken) }).where('id', '=', org).execute()
    await db.updateTable('machine').set({ booked_ai: 0 }).where('org_id', '=', org).execute()
    if (row.key_hash) await deps.openrouter.remove(row.key_hash)
  },

  async pause({ org, why }: { org: string; why: 'idle' | 'credits' | 'deleted' }): Promise<boolean> {
    const machine = await machineOf(org)
    if (!machine?.box_id || machine.state !== 'awake') return false
    if (why === 'idle' && startsToday(machine, deps.now()) >= rules.startsPerDay) return false
    if (!(await move({ org, from: 'awake', to: 'pausing' }))) return false
    const target = await targetOf(org)
    if (why === 'idle' && target) {
      const still = await deps.install.idle(target).catch(() => ({ idle: false, nextRoutineAt: null }))
      if (!still.idle) return !(await move({ org, from: 'pausing', to: 'awake', set: { idle_since: null } }))
      const release = await latestRelease()
      if (release && release.version !== machine.version) {
        const update = await startUpdate({ slug: machine.slug, target, version: release.version })
        if (update === 'started') {
          await move({ org, from: 'pausing', to: 'updating' })
          return false
        }
        if (update === 'current') await db.updateTable('machine').set({ version: release.version }).where('org_id', '=', org).execute()
      }
    }
    if (target) await deps.install.flush(target).catch(() => undefined)
    try {
      await deps.boat.stop(machine.box_id)
    } catch (error) {
      await move({ org, from: 'pausing', to: 'awake' })
      await boatFailed({ org, error, what: 'pause' })
      return false
    }
    await move({ org, from: 'pausing', to: 'asleep', set: { idle_since: null } })
    await machines.snapshot({ org, slug: machine.slug, box: machine.box_id, last: machine.snapshot_at })
    return true
  },

  async snapshot({ org, slug, box, last }: { org: string; slug: string; box: string; last: Date | null }): Promise<void> {
    const now = deps.now()
    if (last && now.getTime() - last.getTime() < rules.snapshotEveryMs) return
    const prefix = `${config.env}-${slug}-`
    try {
      await deps.boat.save({ box, name: `${prefix}${now.toISOString().slice(0, 16).replace(/[-:T]/g, '')}` })
      await db.updateTable('machine').set({ snapshot_at: now }).where('org_id', '=', org).execute()
      await pruneSnapshots(prefix)
    } catch (error) {
      await boatFailed({ org, error, what: 'snapshot' })
    }
  },

  async tick(): Promise<void> {
    const rows = await db.selectFrom('machine').innerJoin('org', 'org.id', 'machine.org_id').select('machine.org_id').where('org.deleted_at', 'is', null).execute()
    for (const { org_id } of rows) await machines.step(org_id).catch((error: unknown) => console.error('machine step failed', org_id, error))
  },

  async step(org: string): Promise<void> {
    if (stepping.has(org)) return
    stepping.add(org)
    try {
      await machines.stepOnce(org)
    } finally {
      stepping.delete(org)
    }
  },

  async stepOnce(org: string): Promise<void> {
    const machine = await machineOf(org)
    if (!machine?.box_id) return
    const now = deps.now()
    const since = now.getTime() - machine.state_at.getTime()
    const target = await targetOf(org)
    if (machine.state === 'waking' && !machine.configured) {
      if (!(await configure(machine))) {
        const current = await machineOf(org)
        if (current?.state !== 'waking' || !current.configure_pid || !target || !(await deps.install.health(target)).ok) return
        await db.updateTable('machine').set({ configured: true, configure_pid: null }).where('org_id', '=', org).execute()
      }
    }
    if (machine.state === 'waking' && target) {
      const health = await deps.install.health(target)
      if (health.ok) {
        const behind = await releasesBehind(health.version)
        const latest = behind >= 2 ? await latestRelease() : undefined
        const update = latest ? await startUpdate({ slug: machine.slug, target, version: latest.version }) : 'refused'
        await move({ org, from: 'waking', to: update === 'started' ? 'updating' : 'awake', set: { version: update === 'current' ? latest!.version : health.version, idle_since: null, ever_ready: true } })
        await record({ kind: 'wake_ok', org, ms: since })
        if (!machine.provisioned) await machines.provision(org)
        await machines.shareApps(org)
        return
      }
      if (since > rules.wakeTimeoutMs) {
        await move({ org, from: 'waking', to: 'asleep', set: { wake_error: 'not_answering' } })
        await stopQuietly(machine.box_id)
        await record({ kind: 'wake_failed', org, ms: since })
        await deps.alert(`${machine.slug}'s computer didn't answer within ${Math.round(rules.wakeTimeoutMs / 1000)} s of waking.`)
      }
      return
    }
    if (machine.state === 'updating' && target) {
      const health = await deps.install.health(target)
      const latest = await latestRelease()
      if (health.ok && health.version === latest?.version) return void await move({ org, from: 'updating', to: 'awake', set: { version: health.version } })
      if (since > rules.updateTimeoutMs) {
        await move({ org, from: 'updating', to: 'awake', set: { version: health.version ?? machine.version } })
        await record({ kind: 'update_failed', org })
        await deps.alert(`${machine.slug} didn't finish updating to ${latest?.version} in 15 minutes. Its install went back to the previous version; check it.`)
      }
      return
    }
    if (machine.state === 'awake' && target) {
      if (!machine.provisioned) await machines.provision(org)
      const idle = await deps.install.idle(target).catch(() => ({ idle: false, nextRoutineAt: null }))
      const nextRoutineAt = idle.nextRoutineAt ? new Date(idle.nextRoutineAt) : null
      if (!idle.idle) return void await db.updateTable('machine').set({ idle_since: null, next_routine_at: nextRoutineAt }).where('org_id', '=', org).execute()
      const idleSince = machine.idle_since ?? now
      await db.updateTable('machine').set({ idle_since: idleSince, next_routine_at: nextRoutineAt }).where('org_id', '=', org).execute()
      if (now.getTime() - idleSince.getTime() >= rules.idleMs) {
        if (await machines.pause({ org, why: 'idle' })) return
      }
      await machines.snapshot({ org, slug: machine.slug, box: machine.box_id, last: machine.snapshot_at })
      return
    }
    if (machine.state === 'asleep' && machine.next_routine_at && !machine.wake_error) {
      const due = machine.next_routine_at.getTime() - rules.preWakeMs <= now.getTime()
      if (due && since >= rules.preWakeEveryMs) await machines.wake({ org, reason: 'routine' })
    }
  },

  async reconcile(): Promise<void> {
    const rows = await db.selectFrom('machine').select(['org_id', 'box_id', 'state', 'ever_ready', 'wake_error']).where('box_id', 'is not', null).execute()
    for (const row of rows) {
      const box = await deps.boat.get(row.box_id!)
      const healthy = row.ever_ready && !row.wake_error
      if (!healthy && row.state !== 'waking' && box && UP.includes(box.state)) await stopQuietly(row.box_id!)
      const state = reconcileState({ ours: row.state, boat: box?.state ?? null, healthy })
      if (state !== row.state) await db.updateTable('machine').set({ state, state_at: deps.now() }).where('org_id', '=', row.org_id).where('state', '=', row.state).execute()
    }
  },

  async sweep(): Promise<void> {
    const now = deps.now()
    const known = new Set((await db.selectFrom('machine').select('box_id').where('box_id', 'is not', null).execute()).map((row) => row.box_id))
    for (const box of await deps.boat.list(`openhut-env=${config.env}`)) {
      if (box.labels?.['openhut-env'] !== config.env || known.has(box.id)) continue
      if (box.createdAt && now.getTime() - new Date(box.createdAt).getTime() < rules.orphanAgeMs) continue
      await deps.boat.remove(box.id)
      await deps.alert(`Deleted an orphaned machine ${box.id} (${box.labels?.['openhut-org'] ?? 'no org'}).`)
    }
    for (const { slug } of await db.selectFrom('machine').innerJoin('org', 'org.id', 'machine.org_id').select('org.slug').where('machine.snapshot_at', 'is not', null).execute()) {
      await pruneSnapshots(`${config.env}-${slug}-`).catch((error: unknown) => console.error('snapshot prune failed', slug, error))
    }
    const gone = await db.selectFrom('machine').innerJoin('org', 'org.id', 'machine.org_id').select(['machine.org_id', 'machine.box_id'])
      .where('org.deleted_at', '<', new Date(now.getTime() - rules.deleteAfterMs)).where('machine.box_id', 'is not', null).execute()
    for (const row of gone) {
      await deps.boat.remove(row.box_id!)
      await db.updateTable('machine').set({ box_id: null, url: null }).where('org_id', '=', row.org_id).execute()
    }
  },
}
