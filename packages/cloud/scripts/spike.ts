const BOAT = process.env.BOAT_API ?? 'https://boat.dev/api/v1'
const OPENROUTER = process.env.OPENROUTER_API ?? 'https://openrouter.ai/api/v1'
const RUN = `spike-${Date.now().toString(36)}`
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))
const made = { boxes: [] as string[], keys: [] as string[] }

function need(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`Set ${name}.`)
  return value
}

async function call(base: string, key: string, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const reply = await fetch(`${base}${path}`, { method, headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) })
  return { status: reply.status, json: await reply.json().catch(() => null) as any }
}

const boat = (method: string, path: string, body?: unknown, headers?: Record<string, string>) => call(BOAT, need('BOAT_API_KEY'), method, path, body, headers)
const mgmt = (method: string, path: string, body?: unknown) => call(OPENROUTER, need('OPENROUTER_PROVISIONING_KEY'), method, path, body)
const print = (check: string, result: Record<string, unknown>) => console.log(JSON.stringify({ check, ...result }))

async function until(id: string, states: string[], ms = 300_000): Promise<number> {
  const t0 = performance.now()
  while (performance.now() - t0 < ms) {
    if (states.includes((await boat('GET', `/sandboxes/${id}`)).json?.sandbox?.state)) return performance.now() - t0
    await sleep(250)
  }
  throw new Error(`${id} never reached ${states}`)
}

async function run(id: string, command: string): Promise<string> {
  const r = await boat('POST', `/sandboxes/${id}/commands`, { command, timeoutSeconds: 60 })
  return String(r.json?.stdout ?? '').trim()
}

async function machine(): Promise<{ id: string; url: string }> {
  const from = process.env.SPIKE_FROM
  const r = await boat('POST', '/sandboxes', { type: 'small', ttlSeconds: null, labels: { 'openhut-env': 'spike', 'openhut-org': RUN }, hostedPorts: [{ port: 80, public: true }], ...from && { from } })
  if (r.status >= 300) throw new Error(`create ${r.status} ${JSON.stringify(r.json)}`)
  made.boxes.push(r.json.sandbox.id)
  await until(r.json.sandbox.id, ['ready', 'idle', 'running'])
  return { id: r.json.sandbox.id, url: r.json.hostedPorts?.[0]?.url ?? '' }
}

async function pauseResume() {
  const box = await machine()
  await run(box.id, 'echo kept > /home/user/disk-marker; sudo -n sh -c "echo kept > /root/disk-marker"; nohup sleep 100000 >/dev/null 2>&1 & echo $! > /home/user/pid; echo inmem > /dev/shm/marker')
  const result: Record<string, unknown> = {}
  for (const [label, asleep] of [['warm', 120_000], ['cold', 660_000]] as const) {
    await boat('POST', `/sandboxes/${box.id}/stop`, {})
    const stopMs = await until(box.id, ['archived'])
    await sleep(asleep)
    const t0 = performance.now()
    await boat('POST', `/sandboxes/${box.id}/resume`, { ttlSeconds: null })
    await until(box.id, ['ready', 'idle', 'running'])
    const upMs = performance.now() - t0
    let installMs: number | null = null
    if (process.env.SPIKE_FROM && box.url) {
      while (performance.now() - t0 < 300_000) {
        if ((await fetch(`${box.url}/api/health`).catch(() => null))?.ok) { installMs = performance.now() - t0; break }
        await sleep(500)
      }
    }
    result[label] = { stopMs: Math.round(stopMs), resumeMs: Math.round(upMs), installAnswersMs: installMs && Math.round(installMs) }
  }
  result.diskKept = (await run(box.id, 'cat /home/user/disk-marker')) === 'kept'
  result.rootKept = (await run(box.id, 'sudo -n cat /root/disk-marker')) === 'kept'
  result.processKept = (await run(box.id, 'kill -0 $(cat /home/user/pid) && echo alive')) === 'alive'
  result.memoryKept = (await run(box.id, 'cat /dev/shm/marker 2>/dev/null')) === 'inmem'
  print('pause and resume', result)
}

async function idleAllowlist() {
  const box = await machine()
  const ps = await run(box.id, 'ps -eo comm= | sort | uniq -c | sort -rn')
  const docker = await run(box.id, 'docker ps --format "{{.Names}} {{.Image}}" 2>/dev/null; docker top openhut 2>/dev/null | tail -n +2 | awk \'{print $8}\' | sort | uniq -c')
  print('idle allowlist', { note: 'Run with SPIKE_FROM=<release snapshot>, after the install has been idle for 10 minutes. Every process here belongs on the allowlist.', ps, docker })
}

async function snapshots() {
  const box = await machine()
  await run(box.id, 'dd if=/dev/urandom of=/root/blob bs=1M count=512 status=none')
  await boat('POST', `/sandboxes/${box.id}/stop`, {})
  await until(box.id, ['archived'])
  const name = `${RUN}-snap`
  const saved = await boat('POST', '/saved-snapshots', { sandboxId: box.id, name })
  const fromRunning = await (async () => {
    const other = await machine()
    await run(other.id, 'sync')
    const r = await boat('POST', '/saved-snapshots', { sandboxId: other.id, name: `${RUN}-running` })
    return { status: r.status, code: r.json?.error?.code ?? null }
  })()
  const limits = (await boat('GET', '/limits')).json
  print('snapshots', { save: saved.status, saveFromRunning: fromRunning, pricing: limits?.overagePrices ?? null, planIncluded: limits?.planIncluded ?? null })
  await boat('DELETE', `/saved-snapshots/${name}`)
  await boat('DELETE', `/saved-snapshots/${RUN}-running`)
}

async function quota() {
  const limits = (await boat('GET', '/limits')).json
  print('quota', { starts: limits?.starts ?? null, concurrent: limits?.sandboxes ?? limits?.concurrent ?? null, wallet: limits?.wallet ?? null, raw: limits })
}

async function domains() {
  const box = await machine()
  const host = await boat('POST', `/sandboxes/${box.id}/host`, { port: 80, public: true, domain: process.env.SPIKE_DOMAIN ?? `${RUN}.cloud.openhut.dev` })
  const byHost = box.url ? await fetch(box.url, { headers: { host: 'acme.cloud.openhut.dev' } }).then((r) => r.status, (e: Error) => e.message) : null
  print('custom domains', { hostCall: host.status, answer: host.json, keepsForeignHost: byHost, note: 'Boat routes by Host, so the proxy sends the box Host and X-Forwarded-Host (CONTRACT.md).' })
}

async function openrouter() {
  const a = await mgmt('POST', '/keys', { name: `openhut:spike:${RUN}`, limit: 0.01, limit_reset: null })
  const key = a.json?.key as string
  const hash = a.json?.data?.hash as string
  made.keys.push(hash)
  const listed = await mgmt('GET', '/keys?include_disabled=true')
  const tagWorks = (listed.json?.data ?? []).some((each: { hash: string }) => each.hash === hash)
  let refused: { afterCalls: number; status: number; body: unknown } | null = null
  for (let i = 0; i < 40 && !refused; i++) {
    const r = await call(OPENROUTER, key, 'POST', '/chat/completions', { model: 'anthropic/claude-opus-5.5', max_tokens: 2048, messages: [{ role: 'user', content: 'Count from 1 to 400.' }] })
    if (r.status !== 200) refused = { afterCalls: i + 1, status: r.status, body: r.json }
  }
  const t0 = performance.now()
  let fresh: number | null = null
  const before = (await mgmt('GET', `/keys/${hash}`)).json?.data?.usage
  await mgmt('PATCH', `/keys/${hash}`, { limit: 0.05 })
  await call(OPENROUTER, key, 'POST', '/chat/completions', { model: 'deepseek/deepseek-v4.1-flash', max_tokens: 64, messages: [{ role: 'user', content: 'hi' }] })
  while (performance.now() - t0 < 120_000) {
    if ((await mgmt('GET', `/keys/${hash}`)).json?.data?.usage !== before) { fresh = performance.now() - t0; break }
    await sleep(1000)
  }
  const disabled = await mgmt('PATCH', `/keys/${hash}`, { disabled: true })
  const afterDisable = await call(OPENROUTER, key, 'POST', '/chat/completions', { model: 'deepseek/deepseek-v4.1-flash', max_tokens: 8, messages: [{ role: 'user', content: 'hi' }] })
  print('openrouter', { tagFilterWorks: tagWorks, refusedAtLimit: refused, usageFreshMs: fresh && Math.round(fresh), disablePatch: disabled.status, disabledKeyStatus: afterDisable.status })
}

const checks: Record<string, () => Promise<void>> = { 'pause-resume': pauseResume, 'idle-allowlist': idleAllowlist, snapshots, quota, domains, openrouter }
const which = process.argv[2] ?? 'all'
try {
  for (const name of which === 'all' ? Object.keys(checks) : [which]) await checks[name]!()
} finally {
  for (const id of made.boxes) await boat('DELETE', `/sandboxes/${id}`, undefined, { 'x-ascii-confirm-delete': id }).catch(() => undefined)
  for (const hash of made.keys) await mgmt('DELETE', `/keys/${hash}`).catch(() => undefined)
}
