import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bareOrg, clock, person, useFakes } from './kit.ts'
import { db } from '../src/db.ts'
import { keyLimits } from '../src/keys.ts'
import { ledger } from '../src/ledger.ts'
import { sync } from '../src/sync.ts'

const fakes = useFakes()

test('the remaining balance is split by last-hour spend', () => {
  const limits = keyLimits({ balance: 4_000_000, orgs: [
    { org: 'a', usage: 1_000_000, lastHour: 300_000, active: true },
    { org: 'b', usage: 500_000, lastHour: 100_000, active: true },
  ] })
  assert.equal(limits.get('a'), 1_000_000 + 3_000_000)
  assert.equal(limits.get('b'), 500_000 + 1_000_000)
})

test('an organization active in the last hour gets at least $0.25', () => {
  const limits = keyLimits({ balance: 4_000_000, orgs: [
    { org: 'busy', usage: 0, lastHour: 1_000_000, active: true },
    { org: 'woke', usage: 200_000, lastHour: 0, active: true },
    { org: 'quiet', usage: 700_000, lastHour: 0, active: false },
  ] })
  assert.equal(limits.get('busy'), 4_000_000)
  assert.equal(limits.get('woke'), 200_000 + 250_000)
  assert.equal(limits.get('quiet'), 700_000)
})

test('the floor never exceeds what is left, and nothing is left at $0', () => {
  const low = keyLimits({ balance: 100_000, orgs: [{ org: 'a', usage: 0, lastHour: 0, active: true }, { org: 'b', usage: 0, lastHour: 0, active: true }] })
  assert.equal(low.get('a'), 100_000)
  assert.equal(low.get('b'), 100_000)
  const broke = keyLimits({ balance: -30_000, orgs: [{ org: 'a', usage: 5_000_000, lastHour: 9, active: true }] })
  assert.equal(broke.get('a'), 5_000_000)
})

test('with no activity anywhere, the balance is split evenly', () => {
  const limits = keyLimits({ balance: 3_000_000, orgs: [{ org: 'a', usage: 0, lastHour: 0, active: false }, { org: 'b', usage: 10, lastHour: 0, active: false }] })
  assert.equal(limits.get('a'), 1_500_000)
  assert.equal(limits.get('b'), 1_500_010)
})

async function keyed(owner: string) {
  const org = await bareOrg({ owner, state: 'awake', box: (await fakes.boat.boat.create({ from: 'x', labels: {}, env: {}, key: randomUUID() })).id })
  const key = await fakes.openrouter.openrouter.create({ name: `openhut:dev:${org}`, limit: 0 })
  await db.updateTable('org').set({ key_hash: key.hash }).where('id', '=', org).execute()
  return { org, hash: key.hash }
}

test('a sync books usage, sets each key limit, and at $0 disables the key and pauses the machine', async () => {
  const owner = await person()
  const a = await keyed(owner.id)
  const b = await keyed(owner.id)
  fakes.openrouter.keys.get(a.hash)!.usage = 1
  await sync.all()
  assert.equal(await ledger.balance(owner.id), 4_000_000)
  assert.equal(fakes.openrouter.keys.get(a.hash)!.limit, 1 + 4)
  assert.equal(fakes.openrouter.keys.get(b.hash)!.limit, 0)
  fakes.openrouter.keys.get(a.hash)!.usage = 5.2
  await sync.all()
  assert.equal(await ledger.balance(owner.id), -200_000)
  assert.equal(fakes.openrouter.keys.get(a.hash)!.disabled, true)
  assert.equal(fakes.openrouter.keys.get(b.hash)!.disabled, true)
  const machine = await db.selectFrom('machine').select('state').where('org_id', '=', a.org).executeTakeFirstOrThrow()
  assert.equal(machine.state, 'asleep')
  await db.insertInto('ledger').values({ person_id: owner.id, org_id: null, kind: 'grant', micros: 5_000_000, note: null, by: 'mo', idem: null }).execute()
  await sync.all()
  assert.equal(fakes.openrouter.keys.get(a.hash)!.disabled, false)
})

test('a refused key with money left marks the organization active, syncs and says retry', async () => {
  const owner = await person()
  const a = await keyed(owner.id)
  const b = await keyed(owner.id)
  fakes.openrouter.keys.get(a.hash)!.usage = 2
  await sync.all()
  assert.equal(fakes.openrouter.keys.get(b.hash)!.limit, 0)
  const answer = await sync.refused(b.org)
  assert.equal(answer.retry, true)
  assert.equal(fakes.openrouter.keys.get(b.hash)!.limit, 0.25)
  assert.ok(clock.now)
})

test('the kill switch disables the key at the next sync', async () => {
  const owner = await person()
  const a = await keyed(owner.id)
  await db.updateTable('org').set({ disabled: true }).where('id', '=', a.org).execute()
  await sync.all()
  assert.equal(fakes.openrouter.keys.get(a.hash)!.disabled, true)
})
