import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bareOrg, clock, person, useFakes } from './kit.ts'
import { db } from '../src/db.ts'
import { ledger } from '../src/ledger.ts'

useFakes()

test('approving an email inserts one $5 grant, and only approval does', async () => {
  const waiting = await person({ approved: false })
  assert.equal(await ledger.balance(waiting.id), 0)
  await db.updateTable('person').set({ approved: true }).where('email', '=', waiting.email).execute()
  await db.updateTable('person').set({ approved: false }).where('id', '=', waiting.id).execute()
  await db.updateTable('person').set({ approved: true }).where('id', '=', waiting.id).execute()
  assert.equal(await ledger.balance(waiting.id), 5_000_000)
})

test('balance is grants minus usage, and a sync books only the new usage', async () => {
  const owner = await person()
  const org = await bareOrg({ owner: owner.id })
  assert.equal(await ledger.book({ org, kind: 'ai', source: 'ai-src', cumulative: 1_200_000 }), 1_200_000)
  assert.equal(await ledger.book({ org, kind: 'ai', source: 'ai-src', cumulative: 1_200_000 }), 0)
  assert.equal(await ledger.book({ org, kind: 'ai', source: 'ai-src', cumulative: 1_000_000 }), 0)
  assert.equal(await ledger.book({ org, kind: 'ai', source: 'ai-src', cumulative: 1_500_000 }), 300_000)
  await ledger.book({ org, kind: 'computer', source: 'computer-src', cumulative: 250_000 })
  await ledger.charge({ org, kind: 'computer', micros: 50_000, note: 'Start', idem: 'start:x:1' })
  await ledger.charge({ org, kind: 'computer', micros: 50_000, note: 'Start', idem: 'start:x:1' })
  assert.equal(await ledger.balance(owner.id), 5_000_000 - 1_500_000 - 250_000 - 50_000)
  await db.insertInto('ledger').values({ person_id: owner.id, org_id: null, kind: 'grant', micros: 10_000_000, note: 'Asked for more', by: 'mo', idem: null }).execute()
  assert.equal(await ledger.balance(owner.id), 13_200_000)
})

test('usage is charged to whoever owns the organization at that moment', async () => {
  const first = await person()
  const second = await person()
  const org = await bareOrg({ owner: first.id })
  await ledger.book({ org, kind: 'ai', source: 'ai-src', cumulative: 1_000_000 })
  await db.updateTable('org').set({ owner_id: second.id }).where('id', '=', org).execute()
  await ledger.book({ org, kind: 'ai', source: 'ai-src', cumulative: 1_400_000 })
  assert.equal(await ledger.balance(first.id), 4_000_000)
  assert.equal(await ledger.balance(second.id), 4_600_000)
})

test('the statement breaks usage down by organization, then AI or computer, then agent', async () => {
  const owner = await person()
  const org = await bareOrg({ owner: owner.id })
  await ledger.book({ org, kind: 'ai', source: 'ai-src', cumulative: 610_000 })
  await ledger.book({ org, kind: 'computer', source: 'computer-src', cumulative: 270_000 })
  await ledger.agentTurn({ org, agent: 'a1', name: 'Weekly digest', micros: 340_000, now: clock.now })
  await ledger.agentTurn({ org, agent: 'a1', name: 'Weekly digest', micros: 1_000, now: clock.now })
  await ledger.agentTurn({ org, agent: 'a2', name: 'CI Fixer', micros: 190_000, now: clock.now })
  const statement = await ledger.statement({ person: owner.id, now: clock.now })
  assert.equal(statement.balance, 5_000_000 - 880_000)
  assert.equal(statement.orgs.length, 1)
  assert.deepEqual({ ai: statement.orgs[0]!.ai, computer: statement.orgs[0]!.computer }, { ai: 610_000, computer: 270_000 })
  assert.deepEqual(statement.orgs[0]!.agents.map((agent) => [agent.name, agent.micros, agent.turns]), [['Weekly digest', 341_000, 2], ['CI Fixer', 190_000, 1]])
})

test('a rotated key starts its own count, so repeated totals still book', async () => {
  const owner = await person()
  const org = await bareOrg({ owner: owner.id })
  await ledger.book({ org, kind: 'ai', source: 'old-key', cumulative: 1_000_000 })
  await db.updateTable('machine').set({ booked_ai: 0 }).where('org_id', '=', org).execute()
  assert.equal(await ledger.book({ org, kind: 'ai', source: 'new-key', cumulative: 1_000_000 }), 1_000_000)
  assert.equal(await ledger.balance(owner.id), 3_000_000)
})
