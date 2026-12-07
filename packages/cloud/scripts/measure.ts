// Times first starts through the real control plane against real Boat: DATABASE_URL=<throwaway Postgres> BOAT_API_KEY=… OPENROUTER_PROVISIONING_KEY=… node scripts/measure.ts <snapshot> [version] [runs]
// Each run creates an organization through the API (the machine is then driven every 250 ms), sends a member request that the proxy holds
// until the computer answers, and notes from inside the box when Docker, the OpenHut image, its container and local health come up.
// Prints one JSON row per run (seconds from the create request), then deletes every box and key it made.
const SNAPSHOT = process.argv[2] ?? 'openhut-0-6-1096'
const VERSION = process.argv[3] ?? SNAPSHOT.replace(/^.*?(\d+)-(\d+)-(\d+)$/, '$1.$2.$3')
const RUNS = Number(process.argv[4] ?? 3)
if (!process.env.DATABASE_URL || !process.env.BOAT_API_KEY || !process.env.OPENROUTER_PROVISIONING_KEY) throw new Error('Set DATABASE_URL, BOAT_API_KEY and OPENROUTER_PROVISIONING_KEY.')
Object.assign(process.env, { CLOUD_ENV: 'smoke', CLOUD_URL: 'https://smoke.cloud.openhut.dev', DEV_SIGN_IN: '0', CLOUD_APP_DIR: '/nonexistent' })

const { db, migrate } = await import('../src/db.ts')
const { buildApp } = await import('../src/app.ts')
const { signIn } = await import('../src/auth.ts')
const { config } = await import('../src/config.ts')
const { deps } = await import('../src/deps.ts')
const { UP } = await import('../src/boat.ts')
const { machineOf } = await import('../src/machines.ts')
const { targetOf } = await import('../src/install.ts')

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))
deps.alert = async (text) => console.error(`alert: ${text}`)
await migrate()
await db.deleteFrom('release').execute()
await db.insertInto('release').values({ version: VERSION, snapshot: SNAPSHOT, at: new Date(Date.now() - 60_000) }).execute()
const email = `measure-${Date.now()}@openhut.dev`
const cookie = `oh_cloud=${await signIn({ email, name: 'Measure', sub: null })}`
await db.updateTable('person').set({ approved: true }).where('email', '=', email).execute()
const app = await buildApp()

const SAMPLER = `up() { cut -d' ' -f1 /proc/uptime; }; last=; end=$(( $(date +%s) + 300 )); echo "boot $(up)"
while [ $(date +%s) -lt $end ]; do
  s="docker=$(systemctl is-active docker 2>/dev/null) image=$(docker image inspect openhut-local:${VERSION} >/dev/null 2>&1 && echo yes || echo no) openhut=$(docker inspect -f '{{.State.Status}}' openhut 2>/dev/null | head -1) local=$(curl -s -o /dev/null -m 1 -w '%{http_code}' http://127.0.0.1:8787/api/health)"
  [ "$s" = "$last" ] || echo "$(up) $s"; last=$s; sleep 0.2
done`

async function output(box: string, pid: string): Promise<string> {
  const reply = await fetch(`${config.boatApi}/sandboxes/${box}/commands/${pid}?tailBytes=60000`, { headers: { authorization: `Bearer ${config.boatKey}` } })
  return ((await reply.json()) as { stdout: string }).stdout
}

async function run(n: number): Promise<Record<string, unknown>> {
  const t0 = Date.now()
  const wall = () => Number(((Date.now() - t0) / 1000).toFixed(1))
  const row: Record<string, unknown> = { run: n, snapshot: SNAPSHOT }
  const { slug } = (await app.inject({ method: 'POST', url: '/api/orgs', headers: { cookie, origin: config.url }, payload: { name: `Measure ${n} ${Date.now().toString(36)}` } })).json() as { slug: string }
  const made = { slug, id: (await db.selectFrom('org').select('id').where('slug', '=', slug).executeTakeFirstOrThrow()).id }
  row.created = wall()
  const held = app.inject({ method: 'GET', url: `/${made.slug}/api/health`, headers: { cookie, origin: config.url } }).then((reply) => ({ status: reply.statusCode, at: wall() }))
  let box = ''
  let sampler = ''
  let samplerAt = 0
  while (!row.ready || !sampler) {
    const machine = (await machineOf(made.id))!
    if (machine.wake_error) throw new Error(`run ${n}: ${machine.wake_error}`)
    if (machine.box_id && !box) { box = machine.box_id; row.boxMade = wall() }
    if (box && !row.boxUp && UP.includes((await deps.boat.get(box))?.state ?? '')) {
      row.boxUp = wall()
      sampler = await deps.boat.start({ box, command: SAMPLER, env: {} })
      samplerAt = wall()
    }
    if (machine.state === 'awake' && !row.ready) row.ready = wall()
    if (Date.now() - t0 > 300_000) throw new Error(`run ${n} didn't get ready in 5 minutes`)
    await sleep(100)
  }
  for (let i = 0; i < 50 && !(await machineOf(made.id))!.provisioned; i++) await sleep(100)
  row.bootstrapped = wall()
  const proxied = await held
  row.heldRequest = `${proxied.status} at ${proxied.at}`
  const target = (await targetOf(made.id))!
  const agentd = async () => ((await (await fetch(`${target.url}/api/health`, { headers: { 'x-openhut-proxy': target.secret } }).catch(() => null))?.json().catch(() => null)) as { agentd?: boolean } | null)?.agentd === true
  for (let i = 0; i < 600 && !(await agentd()); i++) await sleep(500)
  row.agentsReady = (await agentd()) ? wall() : 'over 5 min'
  const inside = (await output(box, sampler)).replace(/\n(?![\d.]+ |boot)/g, ' ')
  const boot = Number(/^boot ([\d.]+)/m.exec(inside)![1])
  const seen = (pattern: RegExp) => { const line = inside.split('\n').find((each) => pattern.test(each)); return line ? Number((samplerAt + Number(line.split(' ')[0]) - boot).toFixed(1)) : null }
  Object.assign(row, { dockerActive: seen(/docker=active/), imageLoaded: seen(/image=yes/), containerRunning: seen(/openhut=running/), localHealth: seen(/local=(200|403)/) })
  await deps.boat.remove(box)
  return row
}

let failed = false
try {
  for (let n = 1; n <= RUNS; n++) console.log(JSON.stringify(await run(n)))
} catch (error) {
  failed = true
  console.error(`FAILED: ${error instanceof Error ? error.message : error}`)
} finally {
  for (const box of await deps.boat.list('openhut-env=smoke')) await deps.boat.remove(box.id).catch((error: unknown) => console.error(`couldn't delete ${box.id}: ${error}`))
  for (const key of await deps.openrouter.list('openhut:smoke:')) await deps.openrouter.remove(key.hash)
  console.error(`left: ${(await deps.boat.list('openhut-env=smoke')).length} boxes, ${(await deps.openrouter.list('openhut:smoke:')).length} keys`)
  await app.close()
  await db.destroy()
  process.exit(failed ? 1 : 0)
}
