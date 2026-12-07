const BOAT = process.env.BOAT_API ?? 'https://boat.dev/api/v1'
const KEY = process.env.BOAT_API_KEY
const INSTALLER = process.argv[2] ?? 'https://openhut.dev/'
const PORT = Number(process.env.INSTALL_PORT ?? 8787)
const BIND = 'OPENHUT_BIND=0.0.0.0'
if (!KEY) throw new Error('Set BOAT_API_KEY.')

async function boat<T>(method: string, path: string, body?: unknown, timeout = 30_000): Promise<T> {
  const reply = await fetch(`${BOAT}${path}`, {
    method, headers: { authorization: `Bearer ${KEY}`, ...body !== undefined && { 'content-type': 'application/json' }, ...method === 'DELETE' && { 'x-ascii-confirm-delete': path.split('/').at(-1)! } },
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(timeout),
  })
  const json = await reply.json().catch(() => null)
  if (!reply.ok) throw new Error(`Boat answered ${reply.status} to ${method} ${path}: ${JSON.stringify(json)}`)
  return json as T
}

async function root(box: string, command: string): Promise<string> {
  const { processId } = await boat<{ processId: string }>('POST', `/sandboxes/${box}/commands`, { command, user: 'root', detached: true })
  for (;;) {
    await new Promise((done) => setTimeout(done, 5_000))
    const status = await boat<{ running: boolean; exitCode: number | null; stdout: string; stderr: string }>('GET', `/sandboxes/${box}/commands/${processId}?tailBytes=4000`)
    if (status.running) continue
    if (status.exitCode !== 0) throw new Error(`"${command}" failed (${status.exitCode}): ${status.stderr || status.stdout}`)
    return status.stdout.trim()
  }
}

const script = await (await fetch(INSTALLER)).text()
const build = /^OPENHUT_BUILD="([0-9A-Za-z_.-]+)"$/m.exec(script)?.[1]
if (!build) throw new Error(`${INSTALLER} has no OPENHUT_BUILD; give the URL of a published install.sh.`)
const snapshot = process.env.SNAPSHOT ?? `openhut-${build.replaceAll('.', '-')}`
const local = `openhut-local:${build}`
console.log(`Building ${snapshot} from ${INSTALLER}`)

const shim = (docker: string) => [
  '#!/bin/sh',
  `[ "\${1:-}" = --config ] && [ "\${3:-}" = pull ] && ${docker} image inspect "$5" >/dev/null 2>&1 && exit 0`,
  `exec ${docker} "$@"`,
].join('\n')
const configure = [
  'i=0',
  `until docker image inspect ${local} >/dev/null 2>&1 || [ $i -ge 300 ]; do i=$((i+1)); sleep 0.2; done`,
  `if docker image inspect ${local} >/dev/null 2>&1; then export OPENHUT_IMAGE=${local} PATH="/opt/openhut-cloud/bin:$PATH"; fi`,
  'exec sh /opt/openhut-cloud/install.sh proxy "$1"',
].join('\n')
const file = (path: string, text: string, mode: string) => `echo ${Buffer.from(`${text}\n`).toString('base64')} | base64 -d > ${path} && chmod ${mode} ${path}`
const prepare = [
  'set -eu',
  `printf 'FROM %s\\nLABEL dev.openhut.cloud=${build}\\n' "$(docker inspect -f '{{.Config.Image}}' openhut)" | docker build -q -t ${local} - >/dev/null`,
  'docker rm -f openhut openhut-updater openhut-runtime >/dev/null 2>&1 || true',
  'docker network rm openhut >/dev/null 2>&1 || true',
  'docker volume rm -f openhut-data openhut-runtime-data openhut-runtime >/dev/null',
  'mkdir -p /opt/openhut-cloud/bin',
  file('/opt/openhut-cloud/configure.sh', configure, '700'),
  `D=$(command -v docker) && echo ${Buffer.from(shim('DOCKER')).toString('base64')} | base64 -d | sed "s|DOCKER|$D|g" > /opt/openhut-cloud/bin/docker && chmod 755 /opt/openhut-cloud/bin/docker`,
  'sync',
].join(' && ')

const { sandbox } = await boat<{ sandbox: { id: string } }>('POST', '/sandboxes', { type: process.env.BOAT_SIZE ?? 'small', ttlSeconds: 3600, labels: { 'openhut-env': 'release' } })
try {
  await root(sandbox.id, `mkdir -p /opt/openhut-cloud && curl -fsSL ${JSON.stringify(INSTALLER)} -o /opt/openhut-cloud/install.sh && chmod 700 /opt/openhut-cloud/install.sh && grep -qx 'OPENHUT_BUILD="${build}"' /opt/openhut-cloud/install.sh && ${BIND} sh /opt/openhut-cloud/install.sh proxy ${PORT}`)
  const health = JSON.parse(await root(sandbox.id, `for i in $(seq 60); do docker exec openhut curl -fsS http://127.0.0.1:8787/api/health && exit 0; sleep 2; done; exit 1`)) as { build?: string }
  if (health.build !== build) throw new Error(`The install answers build ${health.build}, not ${build}.`)
  await root(sandbox.id, prepare)
  await boat('POST', `/sandboxes/${sandbox.id}/stop`, {})
  for (;;) {
    const { sandbox: now } = await boat<{ sandbox: { state: string } }>('GET', `/sandboxes/${sandbox.id}`)
    if (now.state === 'archived') break
    await new Promise((done) => setTimeout(done, 3_000))
  }
  await boat('POST', '/saved-snapshots', { sandboxId: sandbox.id, name: snapshot })
  for (;;) {
    const { snapshot: saved } = await boat<{ snapshot: { status: string } }>('GET', `/saved-snapshots/${encodeURIComponent(snapshot)}`)
    if (saved.status === 'ready') break
    if (saved.status === 'failed') throw new Error(`Boat couldn't save ${snapshot}.`)
    await new Promise((done) => setTimeout(done, 5_000))
  }
} finally {
  await boat('DELETE', `/sandboxes/${sandbox.id}`).catch((error: unknown) => console.error(`Delete sandbox ${sandbox.id} by hand: ${String(error)}`))
}

console.log(`Saved ${snapshot}. Register it on the control plane:`)
console.log(`insert into release (version, snapshot) values ('${build}', '${snapshot}') on conflict (version) do update set snapshot = excluded.snapshot, at = now();`)
