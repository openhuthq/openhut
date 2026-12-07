process.env.DEV_SIGN_IN = '1'
const { fakeBoat, fakeInstall, fakeOpenRouter, person, release } = await import('../test/kit.ts')
const { deps } = await import('../src/deps.ts')
const { db } = await import('../src/db.ts')
const { buildApp } = await import('../src/app.ts')
const { config } = await import('../src/config.ts')
const { ledger } = await import('../src/ledger.ts')
const { orgs } = await import('../src/orgs.ts')
const { machines } = await import('../src/machines.ts')

Object.assign(deps, { boat: fakeBoat().boat, openrouter: fakeOpenRouter().openrouter, install: fakeInstall().install, now: () => new Date(), alert: async (text: string) => console.log(`[alert] ${text}`) })
await release('v1', new Date())

const sam = await person()
await db.updateTable('person').set({ email: 'sam@acme.com', name: 'Sam' }).where('id', '=', sam.id).execute()
const acme = await orgs.create({ person: sam.id, slug: 'acme', name: 'Acme' })
await machines.create(acme.id)
const personal = await orgs.create({ person: sam.id, slug: 'personal', name: 'Personal' })
await machines.create(personal.id)
for (const org of [acme.id, personal.id]) {
  await machines.step(org)
  await db.updateTable('machine').set({ state: 'asleep' }).where('org_id', '=', org).execute()
}
await ledger.book({ org: acme.id, kind: 'ai', source: 'ai-src', cumulative: 610_000 })
await ledger.book({ org: acme.id, kind: 'computer', source: 'computer-src', cumulative: 170_000 })
for (const [id, name, micros, turns] of [['a1', 'Weekly digest', 340_000, 212], ['a2', 'CI Fixer', 190_000, 131], ['a3', 'DB Keeper', 80_000, 40]] as const) {
  await db.insertInto('agent_usage').values({ org_id: acme.id, agent_id: id, name, month: new Date().toISOString().slice(0, 7), micros, turns }).execute()
}
const broke = await person()
await db.updateTable('person').set({ email: 'broke@example.com' }).where('id', '=', broke.id).execute()
const empty = await orgs.create({ person: broke.id, slug: 'spent', name: 'Spent' })
await machines.create(empty.id)
await db.updateTable('machine').set({ state: 'asleep' }).where('org_id', '=', empty.id).execute()
await db.insertInto('ledger').values({ person_id: broke.id, org_id: empty.id, kind: 'ai', micros: 5_100_000, note: null, by: 'sync', idem: null }).execute()
await db.insertInto('event').values({ kind: 'sync_ok', org_id: null, ms: null, at: new Date(Date.now() - 3 * 60_000) }).execute()

const app = await buildApp()
await app.listen({ port: config.port, host: '127.0.0.1' })
console.log(`Demo on ${config.url}: sign in as sam@acme.com (owner), broke@example.com ($0) or anyone else (waitlist).`)
