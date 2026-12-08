import { execFile, spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { promisify } from 'node:util'
import { FIREWALL } from '../network/ports.ts'
import { agentIp, freshNetwork } from '../network/subnet.ts'
import { cli, EXEC, errorText, isRecord } from '../util.ts'
import type { Exec, Mount, Pull, Sandboxes, SandboxSpec, SandboxState } from './sandbox.ts'
import { migrate, migrationsFor } from '../migrations/index.ts'

const exec = promisify(execFile)
const PULL_LOG = '/var/log/openhut/pull.log'

const { list: MIGRATIONS } = migrationsFor('docker')

let runsc: Promise<boolean> | undefined
let swept = false

export const docker: Sandboxes = {
  name: 'docker',

  async ready() {
    if (!swept) {
      swept = true
      for (const each of (await docker.list()).filter((made) => made.running)) migrateLater(each.id)
    }
    return exec(FIREWALL, ['--check'], EXEC).then(() => ({ ok: true }), () => ({ ok: false, reason: 'firewall is off' }))
  },

  async health(image) {
    const ready = await imageReady(image)
    return { imageReady: ready, gvisor: ready ? await gvisorOn(image) : undefined, pull: pullOf(await readFile(PULL_LOG, 'utf8').catch(() => '')) }
  },

  async create(spec) {
    if (spec.net === undefined) throw new Error('an agent container needs its network number')
    const name = `ag-${spec.id}`
    await cli('rm', '-f', name).catch(ignoreMissing)
    await freshNetwork({ id: spec.id, net: spec.net })
    await cli(...createArgs({ spec: { ...spec, image: await digestOf(spec.image) }, gvisor: await gvisorOn(spec.image) }))
  },

  async set(id, state, seconds = 10) {
    const [running, paused] = (await cli('inspect', '--format', '{{.State.Running}} {{.State.Paused}}', `ag-${id}`)).trim().split(' ').map((flag) => flag === 'true')
    if (paused && state !== 'paused') await cli('unpause', `ag-${id}`)
    if (state === 'running' && !running) {
      await cli('start', `ag-${id}`)
      migrateLater(id)
    }
    if (state === 'paused' && running && !paused) await cli('pause', `ag-${id}`)
    if (state === 'stopped' && running) await cli('stop', '-t', String(seconds), `ag-${id}`)
  },

  async processes(id) {
    return (await cli('top', `ag-${id}`, '-eo', 'comm')).split('\n').slice(1).map((line) => line.trim()).filter(Boolean)
  },

  async remove(id) {
    await cli('rm', '-f', `ag-${id}`).catch(ignoreMissing)
    await cli('network', 'rm', `ag-${id}`).catch(ignoreMissing)
  },

  async exec({ id, command, stdin = false }): Promise<Exec> {
    const proc = spawn('docker', ['exec', ...(stdin ? ['-i'] : []), `ag-${id}`, ...command], { stdio: ['pipe', 'pipe', 'ignore'] })
    if (!stdin) proc.stdin.end()
    const exit = new Promise<number>((resolve, reject) => {
      proc.on('error', reject)
      proc.on('close', (code) => resolve(code ?? -1))
    })
    exit.catch(() => undefined)
    return { stdin: stdin ? proc.stdin : null, stdout: proc.stdout, exit, kill: () => proc.kill() }
  },

  async run({ spec, command }) {
    const args = [
      'run', '--rm',
      ...runtimeArgs(await gvisorOn(spec.image)), ...['--user', spec.user, '--network', 'none', '--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges'],
      ...envArgs(spec.env), ...spec.mounts.flatMap(mountArgs), ...spec.tmpfs.flatMap(tmpfsArgs),
      ...['--entrypoint', spec.entrypoint],
      ...[await digestOf(spec.image), ...command],
    ]
    return exec('docker', args, EXEC).then(
      ({ stdout }) => ({ code: 0, stdout }),
      (e: unknown) => {
        if (!isRecord(e) || typeof e.code !== 'number') throw e
        return { code: e.code, stdout: typeof e.stdout === 'string' ? e.stdout : '' }
      },
    )
  },

  async list() {
    const ids = (await cli('ps', '-aq', '--no-trunc', '--filter', 'label=openhut.agent')).split('\n').filter(Boolean)
    if (!ids.length) return []
    const out = await exec('docker', ['inspect', ...ids], EXEC).then(({ stdout }) => stdout, (e: unknown) => {
      if (isRecord(e) && typeof e.stdout === 'string' && e.stdout.trim()) return e.stdout
      throw e
    })
    const rows: unknown = JSON.parse(out)
    return (Array.isArray(rows) ? rows : []).flatMap(stateOf)
  },
}

export function createArgs({ spec, gvisor }: { spec: SandboxSpec; gvisor: boolean }): string[] {
  const labels = { 'openhut.agent': spec.id, 'agent.digest': spec.image, ...spec.labels }
  return [
    'create',
    ...['--name', `ag-${spec.id}`, '--hostname', spec.id, '--restart', 'no'],
    ...Object.entries(labels).flatMap(([name, value]) => ['--label', `${name}=${value}`]),
    ...runtimeArgs(gvisor),
    ...['--user', spec.user, '--init', '--entrypoint', spec.entrypoint],
    ...['--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges'],
    ...['--pids-limit', '512', '--memory', sizeOf(spec.memoryMib), '--cpus', String(spec.cpus), '--log-opt', 'max-size=10m', '--log-opt', 'max-file=3'],
    ...['--network', `ag-${spec.id}`, '--ip', agentIp(spec.net ?? 0)],
    ...envArgs(spec.env),
    ...spec.mounts.flatMap(mountArgs),
    ...spec.tmpfs.flatMap(tmpfsArgs),
    ...[spec.image, ...spec.command],
  ]
}

export function pullOf(log: string): Pull | null {
  const last = log.slice(log.lastIndexOf('Pulling from'))
  const total = last.match(/: Pulling fs layer/g)?.length ?? 0
  if (!log.includes('Pulling from') || !total || /Status: (Downloaded|Image is up to date)/.test(last)) return null
  return { done: last.match(/: Pull complete/g)?.length ?? 0, total, unit: 'layers' }
}

function gvisorOn(image: string): Promise<boolean> {
  runsc ??= probeRunsc(image)
  return runsc
}

function imageReady(image: string): Promise<boolean> {
  return cli('image', 'inspect', image).then(() => true, () => false)
}

async function probeRunsc(image: string) {
  if (!(await cli('info', '--format', '{{json .Runtimes}}').catch(() => '')).includes('"runsc"')) return false
  if (!(await imageReady(image))) {
    runsc = undefined
    return false
  }
  const works = await cli('run', '--rm', '--runtime', 'runsc', '--network', 'none', '--entrypoint', 'true', image).then(() => true, () => false)
  console.log(works ? 'gVisor: on, agents run under runsc' : 'gVisor: runsc is installed but fails here, so agents run as plain containers')
  return works
}

function runtimeArgs(gvisor: boolean) {
  return gvisor ? ['--runtime', 'runsc'] : []
}

function envArgs(env: Record<string, string>) {
  return Object.entries(env).flatMap(([name, value]) => ['-e', `${name}=${value}`])
}

function mountArgs(mount: Mount) {
  return ['--mount', `type=bind,src=${mount.host},dst=${mount.guest}${mount.readOnly ? ',readonly' : ''}`]
}

function tmpfsArgs(tmpfs: SandboxSpec['tmpfs'][number]) {
  return ['--tmpfs', `${tmpfs.guest}:${tmpfs.readOnly ? 'ro' : 'rw,nosuid'},size=${sizeOf(tmpfs.sizeMib)}`]
}

function sizeOf(mib: number) {
  if (mib >= 1024 && mib % 1024 === 0) return `${mib / 1024}g`
  if (Number.isInteger(mib)) return `${mib}m`
  return `${Math.round(mib * 1024)}k`
}

function stateOf(row: unknown): SandboxState[] {
  const config = isRecord(row) ? row.Config : undefined
  const state = isRecord(row) ? row.State : undefined
  const raw = isRecord(config) && isRecord(config.Labels) ? config.Labels : {}
  const labels = Object.fromEntries(Object.entries(raw).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
  const id = labels['openhut.agent']
  if (!id || !isRecord(state)) return []
  const startedAt = typeof state.StartedAt === 'string' && !state.StartedAt.startsWith('0001-') ? state.StartedAt : undefined
  return [{ id, running: state.Running === true, paused: state.Paused === true, startedAt, labels }]
}

async function digestOf(image: string) {
  return cli('image', 'inspect', '--format', '{{index .RepoDigests 0}}', image).catch(() => image)
}

function ignoreMissing(e: unknown) {
  if (!/No such (container|network)|not found/i.test(errorText(e))) throw e
  return ''
}

function migrateLater(id: string) {
  if (!MIGRATIONS.length) return
  const proc = spawn('docker', ['exec', '-i', `ag-${id}`, 'sh', '-se'], { stdio: ['pipe', 'ignore', 'pipe'] })
  let err = ''
  proc.stderr.on('data', (chunk: Buffer) => err = (err + chunk.toString()).slice(-500))
  proc.on('close', (code) => code === 0 || console.error(`docker migrations ag-${id} (${code}): ${err}`))
  proc.on('error', (error) => console.error(`docker migrations ag-${id}: ${String(error)}`))
  proc.stdin.end(migrate({ migrations: MIGRATIONS, root: '/', markers: '/opt/data/.openhut-migrations' }).join('\n'))
}
