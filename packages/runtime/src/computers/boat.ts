import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { dirname } from 'node:path'
import { createInterface } from 'node:readline'
import { PassThrough, Readable } from 'node:stream'
import type { ReadableStream } from 'node:stream/web'
import { BOT_HOME } from '../contract.ts'
import { config } from '../config.ts'
import { computerFiles } from '../files/files.ts'
import { BOT_API_PORT } from '../contract.ts'
import { DiskTooSmall, NoStartsLeft, type Exec, type Computers, type ComputerSpec, type ComputerState } from './computer.ts'

const ROOT = '/opt/agent'

const UP = ['ready', 'idle', 'running']
const SPECS = `${config.data}/boat`
const ENV = 'openhut-env'
const KIND = config.boatEnv
const POLL_MS = 500
const WAKE_MS = 120_000
const AGENT_BROWSER = { version: '0.43.0', x64: '598f2fcb649a6b7a11b7a5c49b3e1269ed56e6a4bd4e361c6d7e8813e7716fcb3600f7cbf57c908cc1c2ea3059ae1c2a0c122f51e4cc093fcfd9cab75cb3d207', arm64: 'f030b6df82c69570a7f00d985c693ac28cb5b938f27b1bed1ddfd33901cbad5dac7d43190fae3b1d31c427217edb3d49d68477e0b681e63a8727d7744440be0b' }
const SNAPSHOT = `openhut-agent-${createHash('sha256').update(`${config.image} ${AGENT_BROWSER.version}`).digest('hex').slice(0, 12)}`
const SMALL_FILE = 1_000_000
const STREAM_PORT = 9223
const SCREEN_INSTALL = 'apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends tigervnc-standalone-server websockify openbox tint2 pcmanfm fonts-noto-cjk fonts-noto-color-emoji >/dev/null && rm -rf /var/lib/apt/lists/*'
// Boxes made before the bot image had Google Chrome keep Chrome for Testing, which Google refuses for sign-in; amd64 only, as
// in packages/runtime/install/agent.Dockerfile.
const CHROME_INSTALL = 'apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends curl ca-certificates >/dev/null && curl -fsSL -o /tmp/chrome.deb https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq /tmp/chrome.deb >/dev/null && rm /tmp/chrome.deb && echo /opt/google/chrome/chrome > /etc/hermes/chromium-executable-path && ln -sf /opt/google/chrome/product_logo_48.png /usr/share/pixmaps/browser.png && rm -rf /var/lib/apt/lists/*'
// Boat leaves ~/tmp out of the saved disk, so bots' worktrees and installs never slow a wake.
const UNSAVED = `cd ${BOT_HOME} && mkdir -p tmp && { grep -qxF /tmp/ .boatignore 2>/dev/null || printf '\\n/tmp/\\n' >> .boatignore; }`
const SETTLE_SECONDS = 900
const RUN_SECONDS = 60
const FEW_STARTS = 10
const LAUNCH_MS = (SETTLE_SECONDS + 300) * 1000
export const FROZE = 'Your computer stopped answering, so OpenHut restarted it. Anything that was running on it stopped; start it again.'
const BAKE = [
  'set -eu',
  'c=$(mktemp -d); echo "{}" > "$c/config.json"',
  `docker --config "$c" pull -q ${config.image} >/dev/null`,
  `rm -rf ${ROOT}; mkdir -p ${ROOT}; id=$(docker create ${config.image}); docker export "$id" | tar -x -C ${ROOT}; docker rm "$id" >/dev/null`,
  `cp -L /etc/resolv.conf ${ROOT}/etc/resolv.conf`,
  `case $(uname -m) in x86_64) N=x64 B=${AGENT_BROWSER.x64} ;; *) N=arm64 B=${AGENT_BROWSER.arm64} ;; esac`,
  `curl -fsSL --retry 4 --retry-all-errors "https://registry.npmjs.org/@agent-browser/cli-linux-$N-gnu/-/cli-linux-$N-gnu-${AGENT_BROWSER.version}.tgz" -o /tmp/agent-browser.tgz`,
  `printf '%s  %s\\n' "$B" /tmp/agent-browser.tgz | sha512sum -c - >/dev/null`,
  `tar -xzf /tmp/agent-browser.tgz -C /tmp package/bin/agent-browser && install -D -m 755 /tmp/package/bin/agent-browser ${ROOT}/usr/local/lib/agent-browser && rm -rf /tmp/agent-browser.tgz /tmp/package`,
  `for dir in '' /.claude /.codex /home /platforms /scripts /skills; do mkdir -p "${ROOT}/opt/data$dir"; done`,
  `chown -R 10000:10000 ${ROOT}/opt/data`,
  `grep -q ' ${ROOT}/proc ' /etc/fstab || printf 'proc ${ROOT}/proc proc defaults 0 0\\n/dev ${ROOT}/dev none rbind 0 0\\n' >> /etc/fstab`,
  'docker rm -f $(docker ps -aq) >/dev/null 2>&1 || true',
  'systemctl disable --now docker.socket docker.service containerd.service >/dev/null 2>&1 || true',
  'systemctl mask docker.socket docker.service containerd.service >/dev/null 2>&1 || true',
  'rm -rf /var/lib/docker /var/lib/containerd /usr/local/rustup /usr/local/cargo /usr/local/go /opt/actions-runner /usr/lib/dotnet /usr/lib/jvm /usr/lib/erlang',
  'apt-get clean >/dev/null 2>&1 || true',
  'sync',
].join('\n')

type Box = { id: string; state: string; type?: string; subdomain?: string; labels: Record<string, string> }
type Saved = { spec: ComputerSpec; startedAt?: string; sleptAt?: string; url?: string; applied?: Record<string, string>; box?: string }
class Refused extends Error {
  code?: string
  constructor(message: string, code?: string) {
    super(message)
    this.code = code
  }
}
type Ran = { exitCode: number | null; stdout: string; stderr?: string }

let snapshot: Promise<string> | undefined
const busy = new Map<string, Promise<unknown>>()
const awake = new Map<string, { users: number; up: Promise<void>; done: () => void }>()
const pushed = new Map<string, string>()
const restarting = new Map<string, Promise<void>>()
const streams = new Map<string, string>()

export const boat: Computers = {
  name: 'boat',

  async ready() {
    void baked().catch((err: unknown) => console.error(`boat snapshot: ${String(err)}`))
    return { ok: true }
  },

  async health() {
    return { imageReady: true }
  },

  async create(spec) {
    const box = await find(spec.id)
    if (box) {
      const now = saved(spec.id)
      const changed = JSON.stringify(appliedOf(now) ?? box.labels) !== JSON.stringify(spec.labels)
      save(spec.id, { ...now, spec, url: now?.url ?? urlOf(box), box: box.id, ...changed && { startedAt: undefined, sleptAt: undefined } })
      return
    }
    const made = await call<{ sandbox: Box; hostedPorts?: { url: string }[] }>('POST', '/sandboxes', {
      from: await baked(), type: config.boatSize, ttlSeconds: null, name: `OpenHut agent ${spec.id}`,
      labels: { [ENV]: KIND, 'openhut.agent': spec.id, ...spec.labels },
      hostedPorts: [{ port: BOT_API_PORT, public: true }],
    })
    save(spec.id, { spec, url: made.hostedPorts?.[0]?.url ?? urlOf(made.sandbox), box: made.sandbox.id })
  },

  async set(id, state) {
    await busy.get(id)
    const box = await boxOf(id)
    const up = UP.includes(box.state)
    const now = saved(id) ?? missing(id)
    if (state !== 'running') {
      if (up) await call('POST', `/sandboxes/${box.id}/stop`, {})
      save(id, { ...now, startedAt: undefined, sleptAt: now.startedAt ? new Date().toISOString() : now.sleptAt })
      return
    }
    if (up && now.startedAt && await alive(box.id)) return
    if (!up) await resume(box.id)
    // Within 10 minutes of a stop Boat usually gives the same machine back with the bot still running, so there is nothing to set up.
    if (!up && now.sleptAt && pushed.has(id) && await alive(box.id)) await push({ id, box: box.id, spec: now.spec })
    else await launch(box.id, now.spec)
    save(id, { ...now, startedAt: new Date().toISOString(), sleptAt: undefined, applied: now.spec.labels })
  },

  async remove(id) {
    const box = await find(id)
    if (box) await call('DELETE', `/sandboxes/${box.id}`, undefined, { extra: { 'x-ascii-confirm-delete': box.id } })
    rmSync(`${SPECS}/${id}.json`, { force: true })
  },

  async exec({ id, command, stdin = false }): Promise<Exec> {
    if (stdin) throw new Error('Boat bots take no input stream yet')
    const spec = (saved(id) ?? missing(id)).spec
    const abort = new AbortController()
    const stdout = new PassThrough()
    let frozen = false
    const exit = (async () => {
      const box = (await boxOf(id)).id
      const silent = setTimeout(() => { frozen = true; abort.abort() }, config.boatFrozenMs)
      await push({ id, box, spec, signal: abort.signal }).catch((err: unknown) => { clearTimeout(silent); throw err })
      const reply = await fetch(url(`/sandboxes/${box}/commands`), {
        method: 'POST', headers: headers(), signal: abort.signal,
        body: JSON.stringify({ command: inside(spec, command), env: spec.env, user: 'root', stream: true, timeoutSeconds: 600 }),
      }).finally(() => clearTimeout(silent))
      if (!reply.ok || !reply.body) throw new Error(`Boat answered ${reply.status}`)
      let code = -1
      for await (const line of createInterface({ input: Readable.fromWeb(reply.body as ReadableStream) })) {
        const frame = JSON.parse(line) as { type: string; data?: string; exitCode?: number | null; message?: string }
        if (frame.type === 'stdout') stdout.write(frame.data ?? '')
        if (frame.type === 'exit') code = frame.exitCode ?? -1
        if (frame.type === 'error') throw new Error(frame.message ?? 'the command failed')
      }
      return code
    })().catch(async (err: unknown) => {
      if (!frozen) throw err
      await restart(id)
      stdout.write(`\n${FROZE}\n`)
      return -1
    }).finally(() => stdout.end())
    exit.catch(() => undefined)
    return { stdin: null, stdout, exit, kill: () => abort.abort() }
  },

  async run({ spec, command, input }) {
    if (!awake.has(spec.id)) await busy.get(spec.id)
    const box = await boxOf(spec.id)
    const exec = () => call<Ran>('POST', `/sandboxes/${box.id}/commands`, { command: inside(spec, [spec.entrypoint, ...command]), env: spec.env, user: 'root', timeoutSeconds: RUN_SECONDS, ...input !== undefined && { stdin: input } }, { timeoutMs: RUN_SECONDS * 1000 })
    const direct = () => exec().catch(async (err: unknown) => {
      if (!(err instanceof Error && err.name === 'TimeoutError') || !saved(spec.id)?.startedAt) throw err
      await restart(spec.id)
      throw new Error(FROZE)
    })
    const ran = UP.includes(box.state) && !awake.has(spec.id) ? await direct() : await woken(spec.id, box.id, exec)
    return { code: ran.exitCode ?? -1, stdout: ran.stdout }
  },

  async list() {
    return (await boxes()).flatMap((box): ComputerState[] => {
      const id = box.labels['openhut.agent']
      const now = id ? saved(id) : undefined
      if (!id || !now) return []
      const up = UP.includes(box.state)
      return [{ id, running: up && !!now.startedAt, paused: !up, startedAt: now.startedAt, labels: { ...box.labels, ...appliedOf(now) } }]
    })
  },

  files: computerFiles((req) => boat.run(req)),

  hasBrowser: () => true,

  async browserEvents(id) {
    const known = streams.get(id) ?? await hosted({ id, port: STREAM_PORT, localhost: true })
    streams.set(id, known)
    const url = new URL(known)
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
    url.searchParams.set('pacing', 'ack')
    url.searchParams.set('maxFps', '1')
    const token = url.searchParams.get('_token')
    const bridge = socketExec(url, token ? { cookie: `_port_auth=${token}` } : undefined)
    void bridge.exit.then((failed) => { if (failed) streams.delete(id) })
    return bridge
  },

  async address(id) {
    return saved(id)?.url
  },

  expose: (id, port) => hosted({ id, port, localhost: false }),

  async sync(id) {
    const box = await boxOf(id)
    if (UP.includes(box.state)) await push({ id, box: box.id, spec: (saved(id) ?? missing(id)).spec })
  },

  async cost(id) {
    const box = await find(id)
    if (!box) return { usd: 0 }
    const { dollars: usd, seconds: billed, billingMultiplier: factor } = await call<{ dollars: number; seconds?: number; billingMultiplier?: number }>('GET', `/sandboxes/${box.id}/usage`)
    // Boat weights machine-seconds by size. Undo that weighting to show elapsed time.
    const elapsed = typeof billed === 'number' && billed >= 0 && typeof factor === 'number' && factor > 0 ? Math.round(billed / factor) : undefined
    return { usd, box: box.id, ...elapsed !== undefined && elapsed <= 2_147_483_647 && { seconds: elapsed } }
  },
}

async function hosted({ id, port, localhost }: { id: string; port: number; localhost: boolean }): Promise<string> {
  const box = await boxOf(id)
  return (await call<{ url: string }>('POST', `/sandboxes/${box.id}/host`, { port, public: false, localhost })).url
}

export function socketExec(url: URL, headers?: Record<string, string>): Exec {
  const ws = new WebSocket(url, headers ? { headers } as never : undefined)
  const stdin = new PassThrough()
  const stdout = new PassThrough()
  ws.addEventListener('open', () => createInterface({ input: stdin }).on('line', (line) => { if (!line.includes('"type":"ping"')) ws.send(line) }))
  ws.addEventListener('message', ({ data }) => stdout.write(`${String(data)}\n`))
  stdin.on('finish', () => ws.close())
  const exit = new Promise<number>((resolve) => {
    const done = (code: number) => () => {
      if (!stdout.writableEnded) stdout.end('{"type":"closed"}\n')
      resolve(code)
    }
    ws.addEventListener('error', done(1))
    ws.addEventListener('close', done(0))
  })
  return { stdin, stdout, exit, kill: () => ws.close() }
}

function baked(): Promise<string> {
  snapshot ??= bake().catch((err: unknown) => {
    snapshot = undefined
    throw err
  })
  return snapshot
}

async function bake(): Promise<string> {
  if (await snapshotStatus() === 'ready') return SNAPSHOT
  const { sandbox } = await call<{ sandbox: Box }>('POST', '/sandboxes', { type: config.boatSize, ttlSeconds: 3600, labels: { [ENV]: 'bake' }, name: `OpenHut snapshot bake (${SNAPSHOT})` })
  try {
    await waitUp(sandbox.id, Infinity)
    const ran = await finished(sandbox.id, await call<{ processId: string }>('POST', `/sandboxes/${sandbox.id}/commands`, { command: described(`bake the agent snapshot ${SNAPSHOT}`, 'sh -se'), stdin: BAKE, user: 'root', detached: true }))
    if (ran.exitCode !== 0) throw new Error(`baking the agent snapshot failed (${ran.exitCode}): ${(ran.stderr || ran.stdout).slice(-500)}`)
    await call('POST', `/sandboxes/${sandbox.id}/stop`, {})
    for (;;) {
      if ((await call<{ sandbox: Box }>('GET', `/sandboxes/${sandbox.id}`)).sandbox.state === 'archived') break
      await pause()
    }
    await call('POST', '/saved-snapshots', { sandboxId: sandbox.id, name: SNAPSHOT })
    for (;;) {
      const status = await snapshotStatus()
      if (status === 'ready') break
      if (status === 'failed') throw new Error(`Boat couldn't save ${SNAPSHOT}`)
      await pause()
    }
  } finally {
    await call('DELETE', `/sandboxes/${sandbox.id}`, undefined, { extra: { 'x-ascii-confirm-delete': sandbox.id } }).catch(() => undefined)
  }
  return SNAPSHOT
}

async function snapshotStatus(): Promise<string | undefined> {
  return (await look<{ snapshot?: { status?: string } }>(`/saved-snapshots/${SNAPSHOT}`))?.snapshot?.status
}

async function finished(box: string, { processId }: { processId: string }, until = Infinity): Promise<Ran> {
  for (;;) {
    const status = await call<Ran & { running: boolean }>('GET', `/sandboxes/${box}/commands/${processId}?tailBytes=4000`)
    if (!status.running) return status
    if (Date.now() > until) throw new Error('the bot\'s box didn\'t finish starting')
    await pause()
  }
}

function writesOf(spec: ComputerSpec): string[] {
  return spec.mounts.flatMap((mount) => {
    const found = mount.readOnly ? statSync(mount.host, { throwIfNoEntry: false }) : undefined
    if (!found?.isFile() || (!mount.host.startsWith(`${config.data}/`) && found.size >= SMALL_FILE)) return []
    const guest = quote(ROOT + mount.guest)
    return [`mkdir -p ${quote(ROOT + dirname(mount.guest))} && echo ${readFileSync(mount.host).toString('base64')} | base64 -d > ${guest} && chmod ${found.mode & 0o111 ? 755 : 644} ${guest}`]
  })
}

async function push({ id, box, spec, signal }: { id: string; box: string; spec: ComputerSpec; signal?: AbortSignal }) {
  const writes = writesOf(spec)
  if (pushed.get(id) === writes.join('\n')) return
  await write(box, writes, signal)
  pushed.set(id, writes.join('\n'))
}

async function write(box: string, writes: string[], signal?: AbortSignal) {
  const ran = await call<Ran>('POST', `/sandboxes/${box}/commands`, { command: described('update the agent\'s files', 'sh -se'), stdin: writes.join('\n'), user: 'root' }, { signal })
  if (ran.exitCode !== 0) throw new Error(`couldn't update the bot's files: ${ran.stderr?.trim() || `exit ${ran.exitCode}`}`)
}

async function alive(box: string): Promise<boolean> {
  return !!(await retried(() => call<Ran>('POST', `/sandboxes/${box}/commands`, { command: described('check the agent runs', 'ps -o comm= -u 10000 || true'), user: 'root' }), Date.now() + WAKE_MS)).stdout.trim()
}

async function launch(box: string, spec: ComputerSpec) {
  const writes = writesOf(spec)
  const dirs = spec.mounts.filter((mount) => mount.readOnly && statSync(mount.host, { throwIfNoEntry: false })?.isDirectory())
  const script = [
    `n=0; while stat -f -c %T ${ROOT} | grep -q fuse && [ $n -lt ${SETTLE_SECONDS} ]; do sleep 1; n=$((n+1)); done`,
    `mountpoint -q ${ROOT}/proc || mount -t proc proc ${ROOT}/proc`,
    `mountpoint -q ${ROOT}/dev || mount --rbind /dev ${ROOT}/dev`,
    ...spec.labels['openhut.computer'] === 'on' ? [
      `[ -x ${ROOT}/usr/bin/pcmanfm ] || chroot ${ROOT} sh -c ${quote(SCREEN_INSTALL)} || true`,
      `[ -x ${ROOT}/opt/google/chrome/chrome ] || [ "$(uname -m)" != x86_64 ] || chroot ${ROOT} sh -c ${quote(CHROME_INSTALL)} || true`,
    ] : [],
    `pkill -u ${spec.user.split(':')[0]} || true`,
    ...dirs.map((mount) => `mkdir -p ${quote(ROOT + mount.guest)} && echo ${tarOf(mount.host)} | base64 -d | tar -xz -C ${quote(ROOT + mount.guest)}`),
    ...writes,
    `${inside(spec, ['sh', '-c', UNSAVED])} || true`,
  ].join('\n')
  const setup = await finished(box, await retried(() => call<{ processId: string }>('POST', `/sandboxes/${box}/commands`, { command: described('write the agent\'s files', 'sh -se'), stdin: script, user: 'root', detached: true }), Date.now() + WAKE_MS), Date.now() + LAUNCH_MS)
  if (setup.exitCode !== 0) throw new Error(`couldn't write the bot's files: ${setup.stderr?.trim() || `exit ${setup.exitCode}`}`)
  pushed.set(spec.id, writes.join('\n'))
  await call('POST', `/sandboxes/${box}/commands`, { command: described('run the agent', inside(spec, ['/bin/sh', '-c', 'while :; do "$@"; sleep 1; done', 'agent', spec.entrypoint, ...spec.command])), env: { ...spec.env, __VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS: '.on.boat.dev' }, user: 'root', detached: true })
}

async function woken<T>(id: string, box: string, work: () => Promise<T>): Promise<T> {
  let wake = awake.get(id)
  if (!wake) {
    let done = () => {}
    const held = new Promise<void>((resolve) => { done = resolve })
    wake = { users: 0, up: resume(box), done }
    awake.set(id, wake)
    busy.set(id, held)
    void held.then(() => { if (busy.get(id) === held) busy.delete(id) })
  }
  wake.users++
  try {
    await wake.up
    return await work()
  } finally {
    if (--wake.users === 0) {
      awake.delete(id)
      await wake.up.then(() => call('POST', `/sandboxes/${box}/stop`, {}), () => undefined).catch((err: unknown) => console.error(`boat stop ${box}: ${String(err)}`))
      wake.done()
    }
  }
}

function restart(id: string): Promise<void> {
  const now = restarting.get(id) ?? (async () => {
    console.error(`boat: ${id}'s box stopped answering; restarting it`)
    const box = await boxOf(id)
    await call('POST', `/sandboxes/${box.id}/stop`, {}).catch((err: unknown) => console.error(`boat stop ${box.id}: ${String(err)}`))
    // Resuming mid-stop would hand the stuck machine straight back.
    const until = Date.now() + WAKE_MS
    while (['stopping', 'archiving'].includes(await stateOf(box.id, until))) await pause()
    save(id, { ...saved(id) ?? missing(id), startedAt: undefined, sleptAt: undefined })
    pushed.delete(id)
    await boat.set(id, 'running')
  })().finally(() => restarting.delete(id))
  restarting.set(id, now)
  return now
}

function described(what: string, command: string) {
  return `: ${quote(`OpenHut: ${what}`)}; ${command}`
}

async function resume(box: string) {
  const until = Date.now() + WAKE_MS
  const { type } = (await call<{ sandbox: Box }>('GET', `/sandboxes/${box}`)).sandbox
  // A resume during a stop takes the same machine back with nothing to download, but only when it keeps its size.
  const body = { ttlSeconds: null, ...type !== config.boatSize && { type: config.boatSize } }
  await retried(() => call('POST', `/sandboxes/${box}/resume`, body), until)
  await waitUp(box, until)
}

// Boat answers these when it did not run the call, so sending it again is safe.
async function retried<T>(work: () => Promise<T>, until: number): Promise<T> {
  for (;;) {
    try {
      return await work()
    } catch (err) {
      if (!(err instanceof Refused) || !['sandbox_stopping', 'sandbox_restoring', 'sandbox_starting'].includes(err.code ?? '') || Date.now() > until) throw err
      await pause()
    }
  }
}

async function waitUp(box: string, until = Date.now() + WAKE_MS) {
  while (!UP.includes(await stateOf(box, until))) await pause()
}

async function stateOf(box: string, until: number) {
  const { state } = (await call<{ sandbox: Box }>('GET', `/sandboxes/${box}`)).sandbox
  if (!UP.includes(state) && Date.now() > until) throw new Error(`the bot's box didn't wake up (still ${state})`)
  return state
}

async function boxes() {
  const all: Box[] = []
  let cursor = ''
  do {
    const page = await call<{ sandboxes: Box[]; pageInfo?: { nextCursor?: string | null } }>('GET', `/sandboxes?limit=200&label=${ENV}%3D${KIND}${cursor && `&cursor=${encodeURIComponent(cursor)}`}`)
    all.push(...page.sandboxes)
    cursor = page.pageInfo?.nextCursor ?? ''
  } while (cursor)
  return all
}

async function find(id: string) {
  const known = saved(id)?.box
  const held = known && await look<{ sandbox: Box }>(`/sandboxes/${known}`)
  if (held) return held.sandbox
  const box = (await boxes()).find((each) => each.labels['openhut.agent'] === id)
  const now = saved(id)
  if (box && now) save(id, { ...now, box: box.id })
  return box
}

async function boxOf(id: string) {
  const box = await find(id)
  if (!box) throw new Error(`No such box: ${id}`)
  return box
}

function urlOf(box: Box): string | undefined {
  return box.subdomain ? `https://${box.subdomain}-${BOT_API_PORT}.on.boat.dev` : undefined
}

function tarOf(dir: string): string {
  return execFileSync('tar', ['-C', dir, '-cz', '.']).toString('base64')
}

function appliedOf(now: Saved | undefined): Record<string, string> | undefined {
  return now && (now.applied ?? now.spec.labels)
}

function saved(id: string): Saved | undefined {
  const path = `${SPECS}/${id}.json`
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) as Saved : undefined
}

function missing(id: string): never {
  throw new Error(`No saved spec for ${id}`)
}

function save(id: string, value: Saved) {
  mkdirSync(SPECS, { recursive: true, mode: 0o700 })
  const path = `${SPECS}/${id}.json`
  writeFileSync(path + '.part', JSON.stringify(value), { mode: 0o600 })
  renameSync(path + '.part', path)
}

function pause(ms = POLL_MS) {
  return new Promise((done) => setTimeout(done, ms))
}

async function call<T>(method: string, path: string, body?: unknown, { extra = {}, signal, timeoutMs = 90_000 }: { extra?: Record<string, string>; signal?: AbortSignal; timeoutMs?: number } = {}): Promise<T> {
  const limit = AbortSignal.timeout(timeoutMs)
  const reply = await fetch(url(path), { method, headers: { ...headers(), ...extra }, body: body === undefined ? undefined : JSON.stringify(body), signal: signal ? AbortSignal.any([signal, limit]) : limit })
  const starting = method === 'POST' && (path === '/sandboxes' || path.endsWith('/resume'))
  if (starting) noteStarts(reply)
  const json = await reply.json().catch(() => null) as { code?: string; error?: { code?: string; message?: string } } | null
  if (!reply.ok) {
    const code = json?.error?.code ?? json?.code
    const message = json?.error?.message ?? `Boat answered ${reply.status}`
    if (path.endsWith('/resume') && (code === 'type_too_small' || (code === 'resume_failed' && /uses .* of disk, which does not fit/.test(message)))) {
      throw new DiskTooSmall(message)
    }
    if (starting && reply.status === 429) throw new NoStartsLeft(message)
    throw new Refused(message, code)
  }
  return json as T
}

function noteStarts(reply: Response) {
  const limits = reply.headers.get('ratelimit') ?? ''
  const left = [...limits.matchAll(/"starts-[^,]*?;\s*r=(\d+)/g)].map(([, count]) => Number(count))
  if (reply.status === 429 || (left.length && Math.min(...left) <= FEW_STARTS)) console.error(`boat starts ${reply.status === 429 ? 'refused' : 'low'}: ${limits}`)
}

async function look<T>(path: string): Promise<T | undefined> {
  const reply = await fetch(url(path), { headers: headers(), signal: AbortSignal.timeout(20_000) })
  if (reply.status === 404) return undefined
  if (!reply.ok) throw new Error(`Boat answered ${reply.status}`)
  return await reply.json() as T
}

function url(path: string) {
  return `${config.boatUrl}${path}`
}

function headers() {
  return { authorization: `Bearer ${config.boatToken}`, 'content-type': 'application/json' }
}

function inside(spec: ComputerSpec, words: string[]) {
  return ['chroot', `--userspec=${spec.user}`, ROOT, ...words].map(quote).join(' ')
}

function quote(word: string) {
  return `'${word.replaceAll("'", `'\\''`)}'`
}
