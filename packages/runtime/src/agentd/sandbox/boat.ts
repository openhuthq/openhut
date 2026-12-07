import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { createInterface } from 'node:readline'
import { PassThrough, Readable } from 'node:stream'
import type { ReadableStream } from 'node:stream/web'
import { config } from '../config.ts'
import type { Exec, Sandboxes, SandboxSpec, SandboxState } from './sandbox.ts'

const ROOT = '/opt/agent'
const UP = ['ready', 'idle', 'running']
const SPECS = `${config.data}/boat`

type Box = { id: string; state: string; labels: Record<string, string> }
type Saved = { spec: SandboxSpec; startedAt?: string }
type Ran = { exitCode: number | null; stdout: string }

export const boat: Sandboxes = {
  name: 'boat',

  async ready() {
    return { ok: true }
  },

  async health() {
    return { imageReady: true, pull: null }
  },

  async create(spec) {
    await boat.remove(spec.id)
    await call('POST', '/sandboxes', { labels: { 'openhut.agent': spec.id, ...spec.labels } })
    save(spec.id, { spec })
  },

  async set(id, state) {
    const box = await boxOf(id)
    const up = UP.includes(box.state)
    if (state !== 'running') {
      if (up) await call('POST', `/sandboxes/${box.id}/stop`, {})
      save(id, { spec: saved(id).spec })
      return
    }
    if (up && saved(id).startedAt) return
    if (!up) await call('POST', `/sandboxes/${box.id}/resume`, { ttlSeconds: null })
    await launch(box.id, saved(id).spec)
    save(id, { spec: saved(id).spec, startedAt: new Date().toISOString() })
  },

  async processes(id) {
    const { processes } = await call<{ processes: { command: string }[] }>('GET', `/sandboxes/${(await boxOf(id)).id}/processes`)
    return processes.map((each) => each.command.split(' ')[0]!.split('/').pop()!)
  },

  async remove(id) {
    const box = (await boxes()).find((each) => each.labels['openhut.agent'] === id)
    if (box) await call('DELETE', `/sandboxes/${box.id}`, undefined, { 'x-ascii-confirm-delete': box.id })
    rmSync(`${SPECS}/${id}.json`, { force: true })
  },

  async exec({ id, command, stdin = false }): Promise<Exec> {
    if (stdin) throw new Error('Boat agents take no input stream yet')
    const abort = new AbortController()
    const reply = await fetch(url(`/sandboxes/${(await boxOf(id)).id}/commands`), {
      method: 'POST', headers: headers(), signal: abort.signal,
      body: JSON.stringify({ command: inside(saved(id).spec, command), env: saved(id).spec.env, user: 'root', stream: true, timeoutSeconds: 600 }),
    })
    if (!reply.ok || !reply.body) throw new Error(`Boat answered ${reply.status}`)
    const stdout = new PassThrough()
    const exit = (async () => {
      let code = -1
      for await (const line of createInterface({ input: Readable.fromWeb(reply.body as ReadableStream) })) {
        const frame = JSON.parse(line) as { type: string; data?: string; exitCode?: number | null; message?: string }
        if (frame.type === 'stdout') stdout.write(frame.data ?? '')
        if (frame.type === 'exit') code = frame.exitCode ?? -1
        if (frame.type === 'error') throw new Error(frame.message ?? 'the command failed')
      }
      return code
    })().finally(() => stdout.end())
    exit.catch(() => undefined)
    return { stdin: null, stdout, exit, kill: () => abort.abort() }
  },

  async run({ spec, command }) {
    const box = await boxOf(spec.id)
    const up = UP.includes(box.state)
    if (!up) await call('POST', `/sandboxes/${box.id}/resume`, { ttlSeconds: null })
    const ran = await call<Ran>('POST', `/sandboxes/${box.id}/commands`, { command: inside(spec, [spec.entrypoint, ...command]), env: spec.env, user: 'root', timeoutSeconds: 600 })
    if (!up) await call('POST', `/sandboxes/${box.id}/stop`, {})
    return { code: ran.exitCode ?? -1, stdout: ran.stdout }
  },

  async list() {
    return (await boxes()).flatMap((box): SandboxState[] => {
      const id = box.labels['openhut.agent']
      if (!id || !existsSync(`${SPECS}/${id}.json`)) return []
      const up = UP.includes(box.state)
      const { startedAt } = saved(id)
      return [{ id, running: up && !!startedAt, paused: !up, startedAt, labels: box.labels }]
    })
  },
}

async function launch(box: string, spec: SandboxSpec) {
  const files = spec.mounts.filter((mount) => mount.readOnly && mount.host.startsWith(`${config.data}/`) && statSync(mount.host, { throwIfNoEntry: false })?.isFile())
  const script = [
    ...files.map((mount) => `mkdir -p ${quote(ROOT + dirname(mount.guest))} && echo ${readFileSync(mount.host).toString('base64')} | base64 -d > ${quote(ROOT + mount.guest)}`),
    ...spec.tmpfs.filter((each) => each.readOnly).map((each) => `mkdir -p ${quote(ROOT + each.guest)} && chmod 555 ${quote(ROOT + each.guest)}`),
  ].join('\n')
  const setup = await call<Ran>('POST', `/sandboxes/${box}/commands`, { command: 'sh -se', stdin: script, user: 'root' })
  if (setup.exitCode !== 0) throw new Error(`couldn't write the agent's files (exit ${setup.exitCode})`)
  await call('POST', `/sandboxes/${box}/commands`, { command: inside(spec, [spec.entrypoint, ...spec.command]), env: spec.env, user: 'root', detached: true })
}

async function boxes() {
  return (await call<{ sandboxes: Box[] }>('GET', '/sandboxes?limit=200')).sandboxes
}

async function boxOf(id: string) {
  const box = (await boxes()).find((each) => each.labels['openhut.agent'] === id)
  if (!box) throw new Error(`No such box: ${id}`)
  return box
}

function saved(id: string): Saved {
  return JSON.parse(readFileSync(`${SPECS}/${id}.json`, 'utf8')) as Saved
}

function save(id: string, value: Saved) {
  mkdirSync(SPECS, { recursive: true, mode: 0o700 })
  writeFileSync(`${SPECS}/${id}.json`, JSON.stringify(value), { mode: 0o600 })
}

async function call<T>(method: string, path: string, body?: unknown, extra: Record<string, string> = {}): Promise<T> {
  const reply = await fetch(url(path), { method, headers: { ...headers(), ...extra }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(90_000) })
  const json = await reply.json().catch(() => null) as { error?: { message?: string } } | null
  if (!reply.ok) throw new Error(json?.error?.message ?? `Boat answered ${reply.status}`)
  return json as T
}

function url(path: string) {
  return `${config.boatUrl}${path}`
}

function headers() {
  return { authorization: `Bearer ${config.boatToken}`, 'content-type': 'application/json' }
}

function inside(spec: SandboxSpec, words: string[]) {
  return ['chroot', `--userspec=${spec.user}`, ROOT, ...words].map(quote).join(' ')
}

function quote(word: string) {
  return `'${word.replaceAll("'", `'\\''`)}'`
}
