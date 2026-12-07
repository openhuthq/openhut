// Real Boat smoke: DATABASE_URL=<throwaway Postgres> BOAT_API_KEY=… OPENROUTER_PROVISIONING_KEY=… node scripts/smoke.ts [release] [snapshot]
// Makes two organizations under CLOUD_ENV=smoke from a registered release snapshot, waits until one answers through Boat's public
// address, fails the other on purpose, remakes it with Try again, then deletes every box and key it made.
const RELEASE = process.argv[2] ?? '0.6.1096'
const SNAPSHOT = process.argv[3] ?? `openhut-${RELEASE.replaceAll('.', '-')}`
if (!process.env.DATABASE_URL || !process.env.BOAT_API_KEY || !process.env.OPENROUTER_PROVISIONING_KEY) throw new Error('Set DATABASE_URL, BOAT_API_KEY and OPENROUTER_PROVISIONING_KEY.')
Object.assign(process.env, { CLOUD_ENV: 'smoke', CLOUD_URL: 'https://smoke.cloud.openhut.dev', DEV_SIGN_IN: '0', CLOUD_APP_DIR: '/nonexistent' })

const { db, migrate } = await import('../src/db.ts')
const { buildApp } = await import('../src/app.ts')
const { signIn } = await import('../src/auth.ts')
const { config } = await import('../src/config.ts')
const { deps } = await import('../src/deps.ts')
const { machineOf, machines } = await import('../src/machines.ts')
const { targetOf } = await import('../src/install.ts')

const started = Date.now()
const log = (text: string) => console.log(`${((Date.now() - started) / 1000).toFixed(0).padStart(4)} s  ${text}`)
deps.alert = async (text) => log(`alert: ${text}`)
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))

await migrate()
await db.insertInto('release').values({ version: RELEASE, snapshot: SNAPSHOT, at: new Date(Date.now() - 60_000) }).onConflict((c) => c.column('version').doNothing()).execute()
const email = `smoke-${Date.now()}@openhut.dev`
const cookie = `oh_cloud=${await signIn({ email, name: 'Smoke', sub: null })}`
await db.updateTable('person').set({ approved: true }).where('email', '=', email).execute()
const app = await buildApp()
const call = async (method: 'GET' | 'POST', url: string, payload?: object) => (await app.inject({ method, url, headers: { cookie, origin: config.url }, payload })).json()

async function until({ slug, want, minutes }: { slug: string; want: string; minutes: number }) {
  const deadline = Date.now() + minutes * 60_000
  let last = ''
  for (;;) {
    const org = await db.selectFrom('org').select('id').where('slug', '=', slug).executeTakeFirstOrThrow()
    await machines.step(org.id).catch((error: unknown) => log(`step failed: ${error instanceof Error ? error.message : error}`))
    const status = await call('GET', `/api/orgs/${slug}/status`)
    const machine = (await machineOf(org.id))!
    const now = `${status.state} [${status.steps.map((step: { done: boolean }) => step.done ? 'x' : ' ').join('')}] machine=${machine.state} box=${machine.box_id} error=${machine.wake_error ?? '-'}`
    if (now !== last) log(`${slug}: ${now}`)
    last = now
    if (status.state === want) return status
    if (Date.now() > deadline) throw new Error(`${slug} didn't reach ${want} in ${minutes} min (last: ${now})`)
    await sleep(5_000)
  }
}

const results: Record<string, unknown> = {}
try {
  const a = await call('POST', '/api/orgs', { name: 'Smoke A' })
  log(`created ${a.slug}`)
  await until({ slug: a.slug, want: 'ready', minutes: 12 })
  const orgA = await db.selectFrom('org').select('id').where('slug', '=', a.slug).executeTakeFirstOrThrow()
  const target = (await targetOf(orgA.id))!
  const health = await fetch(`${target.url}/api/health`, { headers: { 'x-openhut-proxy': target.secret } })
  const anonymous = await fetch(`${target.url}/api/health`)
  results.publicHealth = { withSecret: health.status, body: await health.text(), withoutSecret: anonymous.status }
  log(`public address ${target.url}: with secret ${health.status}, without ${anonymous.status}`)
  results.provisioned = (await machineOf(orgA.id))!.provisioned
  log(`bootstrapped (key and admin token pushed): ${results.provisioned}`)

  const b = await call('POST', '/api/orgs', { name: 'Smoke B' })
  const orgB = await db.selectFrom('org').select('id').where('slug', '=', b.slug).executeTakeFirstOrThrow()
  const firstBox = (await machineOf(orgB.id))!.box_id
  await db.updateTable('machine').set({ url: 'https://127.0.0.1:9' }).where('org_id', '=', orgB.id).execute()
  log(`created ${b.slug} on ${firstBox}, pointed it at a dead address so its first start fails`)
  const failed = await until({ slug: b.slug, want: 'failed', minutes: 8 })
  log(`${b.slug} failed: ${failed.error}; its box is ${(await deps.boat.get(firstBox!))?.state}`)
  await db.insertInto('release').values({ version: `${RELEASE}-smoke`, snapshot: SNAPSHOT }).execute()
  log(`registered a newer release (${RELEASE}-smoke, same snapshot); Try again`)
  log(`wake: ${JSON.stringify(await call('POST', `/api/orgs/${b.slug}/wake`))}`)
  await until({ slug: b.slug, want: 'ready', minutes: 12 })
  const secondBox = (await machineOf(orgB.id))!.box_id
  results.remake = { firstBox, secondBox, firstBoxNow: (await deps.boat.get(firstBox!))?.state ?? 'deleted' }
  log(`remade ${b.slug}: ${firstBox} -> ${secondBox}; old box ${JSON.stringify(results.remake)}`)
  results.ok = true
} catch (error) {
  results.ok = false
  log(`FAILED: ${error instanceof Error ? error.message : error}`)
} finally {
  for (const box of await deps.boat.list('openhut-env=smoke')) {
    await deps.boat.remove(box.id).catch((error: unknown) => log(`couldn't delete ${box.id}: ${error}`))
    log(`deleted box ${box.id}`)
  }
  for (const key of await deps.openrouter.list('openhut:smoke:')) {
    await deps.openrouter.remove(key.hash)
    log(`deleted OpenRouter key ${key.name}`)
  }
  log(`left: ${(await deps.boat.list('openhut-env=smoke')).length} boxes, ${(await deps.openrouter.list('openhut:smoke:')).length} keys`)
  await app.close()
  await db.destroy()
  console.log(JSON.stringify(results))
  process.exit(results.ok ? 0 : 1)
}
