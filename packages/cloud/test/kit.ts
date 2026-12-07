import { randomUUID } from 'node:crypto'
import type { Box, Boat } from '../src/boat.ts'
import { BoatError } from '../src/boat.ts'
import { rules } from '../src/config.ts'
import { db, migrate } from '../src/db.ts'
import { deps } from '../src/deps.ts'
import type { Install, Target } from '../src/install.ts'
import type { OpenRouter, OpenRouterKey } from '../src/keys.ts'
import { random, seal } from '../src/secrets.ts'

await migrate()
rules.driveEveryMs = 0
rules.holdMs = 0

export const clock = { now: new Date('2026-12-06T12:00:00Z') }
export const advance = (ms: number) => { clock.now = new Date(clock.now.getTime() + ms) }

export function fakeBoat() {
  const boxes = new Map<string, Box & { usage: number; env?: Record<string, string> }>()
  const saved: { name: string; createdAt: string; box: string; status: string }[] = []
  const runs: { box: string; command: string; env: Record<string, string> }[] = []
  const exitCode = { value: 0 as number | null }
  const saveStatus = { value: 'ready' }
  const usedKeys = new Map<string, string>()
  const calls: string[] = []
  let failNext: BoatError | undefined
  const fail = () => {
    const error = failNext
    failNext = undefined
    if (error) throw error
  }
  const boat: Boat = {
    async create({ from, labels, env, key }) {
      calls.push(`create ${from}`)
      fail()
      const body = JSON.stringify({ from, labels, env })
      if (usedKeys.has(key) && usedKeys.get(key) !== body) throw new BoatError({ status: 422, code: 'idempotency_key_reused', message: 'This Idempotency-Key was already used with a different request body' })
      usedKeys.set(key, body)
      const box = { id: `bx_${randomUUID().slice(0, 8)}`, state: 'ready', labels, env, createdAt: clock.now.toISOString(), url: 'http://127.0.0.1:9', usage: 0 }
      boxes.set(box.id, box)
      return box
    },
    get: async (id) => boxes.get(id) ?? null,
    list: async (label) => {
      const [key, value] = label.split('=')
      return [...boxes.values()].filter((box) => box.labels?.[key!] === value)
    },
    async stop(id) { calls.push(`stop ${id}`); fail(); boxes.get(id)!.state = 'archived' },
    async resume(id) { calls.push(`resume ${id}`); fail(); boxes.get(id)!.state = 'ready' },
    usage: async (id) => boxes.get(id)?.usage ?? 0,
    async remove(id) { calls.push(`remove ${id}`); boxes.delete(id) },
    async start({ box, command, env }) { calls.push(`start ${box} ${command}`); fail(); runs.push({ box, command, env }); return `pid_${runs.length}` },
    status: async () => ({ running: false, exitCode: exitCode.value }),
    async save({ box, name }) { calls.push(`save ${name}`); saved.push({ name, box, createdAt: clock.now.toISOString(), status: saveStatus.value }) },
    saved: async (prefix) => saved.filter((each) => each.name.startsWith(prefix)),
    async unsave(name) { calls.push(`unsave ${name}`); saved.splice(saved.findIndex((each) => each.name === name), 1) },
    limits: async () => ({ dayUsed: 10, dayLimit: 200, wallet: 42 }),
  }
  return { boat, boxes, saved, calls, runs, exitCode, saveStatus, failNext: (error: BoatError) => { failNext = error } }
}

export function fakeOpenRouter() {
  const keys = new Map<string, OpenRouterKey & { plaintext: string }>()
  const patches: { hash: string; limit?: number; disabled?: boolean }[] = []
  const openrouter: OpenRouter = {
    async create({ name, limit }) {
      const hash = randomUUID()
      const plaintext = `sk-or-${random(8)}`
      keys.set(hash, { hash, name, usage: 0, limit, disabled: false, plaintext })
      return { key: plaintext, hash }
    },
    list: async (prefix) => [...keys.values()].filter((key) => key.name.startsWith(prefix)),
    get: async (hash) => keys.get(hash)!,
    async patch(hash, change) {
      patches.push({ hash, ...change })
      Object.assign(keys.get(hash)!, change)
    },
    async remove(hash) { keys.delete(hash) },
    credits: async () => ({ total: 100, used: 10 }),
  }
  return { openrouter, keys, patches }
}

export function fakeInstall() {
  const state = { healthy: true, idle: true, version: 'v2' as string | null, nextRoutineAt: null as string | null, bootstraps: [] as unknown[], flushes: 0, updates: [] as string[], secrets: [] as unknown[], updateAnswer: 'started' as string | Error, bootstrapError: undefined as Error | undefined }
  const install: Install = {
    health: async (_target: Target) => ({ ok: state.healthy, version: state.healthy ? state.version : null }),
    idle: async () => ({ idle: state.idle, nextRoutineAt: state.nextRoutineAt }),
    async bootstrap(_target, body) { if (state.bootstrapError) throw state.bootstrapError; state.bootstraps.push(body) },
    async secrets(_target, body) { state.secrets.push(body) },
    async flush() { state.flushes++ },
    async update(_target, body) {
      state.updates.push(body.version)
      if (state.updateAnswer instanceof Error) throw state.updateAnswer
      return { status: state.updateAnswer }
    },
  }
  return { install, state }
}

export function useFakes() {
  const boat = fakeBoat()
  const openrouter = fakeOpenRouter()
  const install = fakeInstall()
  const alerts: string[] = []
  Object.assign(deps, { boat: boat.boat, openrouter: openrouter.openrouter, install: install.install, now: () => clock.now, alert: async (text: string) => { alerts.push(text) } })
  return { boat, openrouter, install, alerts }
}

export async function person({ approved = true }: { approved?: boolean } = {}) {
  const id = randomUUID()
  await db.insertInto('person').values({ id, email: `${id.slice(0, 8)}@example.com`, name: null, google_sub: null, approved }).execute()
  return db.selectFrom('person').selectAll().where('id', '=', id).executeTakeFirstOrThrow()
}

export async function release(version = 'v2', at = clock.now) {
  await db.insertInto('release').values({ version, snapshot: `openhut-${version}`, at }).onConflict((c) => c.column('version').doNothing()).execute()
}

export async function bareOrg({ owner, state = 'asleep', box = null }: { owner: string; state?: 'asleep' | 'awake' | 'waking'; box?: string | null }) {
  const id = randomUUID()
  await db.insertInto('org').values({ id, slug: `o-${id.slice(0, 8)}`, name: 'Acme', owner_id: owner, deleted_at: null, admin_token_sealed: null, admin_token_hash: null, key_hash: null, active_at: null }).execute()
  await db.insertInto('machine').values({ org_id: id, secret_sealed: seal('machine-secret'), bootstrap_sealed: seal('boot'), state, box_id: box, url: 'http://127.0.0.1:9', configured: true, ever_ready: true }).execute()
  return id
}
