import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { readFile, rm } from 'node:fs/promises'
import { BlockList, isIP } from 'node:net'
import { promisify } from 'node:util'
import { SSH_ADDRESS } from '@openhut/common/computers.ts'
import { config } from './config.ts'
import { HttpError, messageOf } from './http-error.ts'
import { checkedAddress } from './network.ts'
import { orgScope } from './org-scope.ts'
import { newId, newToken } from './secrets.ts'
import { settings } from './settings.ts'

const LIMIT_MS = 600_000
const GRACE_MS = 10_000
const DOWN = 97
const MAX_OUTPUT = 60_000
const MAX_FILE = 140 << 20
const quoted = (text: string): string => `'${text.replaceAll('\'', '\'\\\'\'')}'`
const dir = (): string => `${config.dataDir}/ssh/${orgScope.current()}`
const making = new Map<string, Promise<void>>()
const starting = new Map<string, Promise<void>>()
const INSIDE = new BlockList()
for (const [net, bits] of [['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['100.64.0.0', 10]] as const) INSIDE.addSubnet(net, bits, 'ipv4')
INSIDE.addSubnet('fc00::', 7, 'ipv6')

type Ran = { output: string; code: number; timedOut: boolean }
type Run = { on: string; script: string; stdin?: string; timeoutMs?: number; max?: number }

export const ssh = {
  async publicKey(): Promise<string> {
    return (await promisify(execFile)('ssh-keygen', ['-y', '-f', await keyFile()])).stdout.trim()
  },

  async run({ on, script, stdin, timeoutMs = LIMIT_MS, max = MAX_OUTPUT }: Run): Promise<Ran> {
    const [, user, host, port = '22'] = SSH_ADDRESS.exec(on) ?? []
    if (!user || !host) throw new HttpError(400, 'Write the address like ubuntu@203.0.113.7.', { param: 'address' })
    const ip = await checkedAddress(host).catch((err: unknown) => { throw new HttpError(400, `OpenHut can't reach ${host}: ${messageOf(err)}`, { param: 'address' }) })
    if (config.cloud && INSIDE.check(ip, isIP(ip) === 6 ? 'ipv6' : 'ipv4')) throw new HttpError(400, `${host} is a private address. Use one that OpenHut Cloud can reach from the internet.`, { param: 'address' })
    const options = { BatchMode: 'yes', IdentitiesOnly: 'yes', ConnectTimeout: 10, ServerAliveInterval: 15, StrictHostKeyChecking: 'accept-new', UserKnownHostsFile: `${dir()}/known_hosts`, HostKeyAlias: `${host}:${port}`, LogLevel: 'ERROR' }
    const key = await keyFile()
    const child = spawn('ssh', ['-F', 'none', '-T', '-i', key, '-p', port, '-l', user, ...Object.entries(options).flatMap(([name, value]) => ['-o', `${name}=${value}`]), '--', ip,
      stdin === undefined ? `exec sh -c 'eval "$(cat)"'` : `exec sh -c ${quoted(script)}`])
    let output = '', said = '', timedOut = false
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => { output = (output + chunk).slice(-max) })
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => { said = (said + chunk).slice(-500) })
    child.stdin.on('error', () => undefined).end(stdin ?? `echo "pid $$" >&2\n${script}`)
    const timer = setTimeout(() => {
      timedOut = true
      const pid = /^pid (\d+)$/m.exec(said)?.[1]
      void (pid ? ssh.run({ on, script: `kill -TERM -${pid}`, timeoutMs: 15_000 }) : Promise.resolve()).catch(() => undefined).finally(() => child.kill())
    }, timeoutMs)
    const code = await new Promise<number>((resolve, reject) => child.on('error', reject).on('close', (exit) => resolve(exit ?? -1))).finally(() => clearTimeout(timer))
    if (code === 255 && said.includes('Permission denied')) throw new HttpError(409, `${on} doesn't have OpenHut's key yet. Run step 1 there as ${user}, then try again.`, { param: 'address' })
    if (code === 255 && !/^pid /m.test(said)) throw new HttpError(503, `OpenHut can't reach ${on}: ${said.trim().split('\n').at(-1) || 'the connection closed'}`, { param: 'address' })
    return { output, code, timedOut }
  },

  async check(on: string): Promise<{ name: string; cpus: number | null; memoryGb: number | null }> {
    const { output } = await ssh.run({ on, timeoutMs: 30_000, script: `docker version >/dev/null 2>&1 && echo docker=yes
echo "name=$(hostname -s 2>/dev/null || hostname)"; echo "cpus=$(nproc 2>/dev/null)"; echo "memory=$(awk '/^MemTotal/ {print $2}' /proc/meminfo 2>/dev/null)"
docker image inspect ${config.computerImage} >/dev/null 2>&1 || nohup docker pull -q ${config.computerImage} </dev/null >/dev/null 2>&1 &` })
    const found = new Map([...output.matchAll(/^(\w+)=(.*)$/gm)].map(([, name = '', value = '']) => [name, value.trim()]))
    const user = on.split('@')[0]
    if (found.get('docker') !== 'yes') throw new HttpError(409, `We reached this computer, but ${user} can't use Docker. Install Docker or add ${user} to the docker group, then try again.`, { param: 'address' })
    const memory = Number(found.get('memory')) / (1 << 20)
    return { name: (found.get('name') || on.split('@')[1] || on).slice(0, 60), cpus: Number(found.get('cpus')) || null, memoryGb: memory ? Math.max(1, Math.round(memory)) : null }
  },

  async answer({ on, request, body }: { on: string; request: Record<string, unknown>; body?: string }): Promise<object> {
    const id = String(request.id)
    const box = `openhut-${id}`
    const path = quoted(String(request.path))
    const paths = (request.paths as string[] | undefined ?? []).map(quoted).join(' ')
    const run = (command: string, more: Partial<Run> = {}) => inside({ on, id, command, ...more })
    const save = async (command: string, stdin?: string) => { if ((await run(command, { stdin })).code !== 0) throw new HttpError(502, `OpenHut couldn't save files on ${on}. Check its free space.`) }
    const docker = (command: string) => ssh.run({ on, script: `docker ${command} ${box} >/dev/null 2>&1; true`, timeoutMs: 60_000 })
    switch (request.cmd) {
      case 'exec': return run(`[ ! -f env.sh ] || . ./env.sh; cd; (${String(request.command)}\n) 2>&1`, { timeoutMs: request.timeoutMs as number | undefined })
      case 'apply': await save(`printf %s ${quoted((request.files as Record<string, string>)['env.sh'] ?? '')} > env.sh`); return { applied: id, change: 'none' }
      case 'write': await save(`mkdir -p "$(dirname ${path})" && base64 -d > ${path}`, body ?? ''); return { path: request.path }
      case 'delete': await save(`rm -rf -- ${paths}`); return { removed: request.paths }
      case 'read': {
        const { output, code } = await run(`[ -f ${path} ] && base64 < ${path}`, { max: MAX_FILE })
        return { body: code === 0 ? output.replace(/\s/g, '') : null }
      }
      case 'stat': {
        const { output } = await run(`for f in ${paths}; do [ -f "$f" ] && echo "$(wc -c < "$f") $f"; done; true`)
        return { files: [...output.matchAll(/^\s*(\d+) (.+)$/gm)].map(([, size, name]) => ({ path: name, size: Number(size) })) }
      }
      case 'top': {
        const { output } = await ssh.run({ on, script: `docker top ${box} -eo pid,comm 2>/dev/null; true`, timeoutMs: 30_000 })
        return { processes: output.split('\n').slice(1).map((line) => line.trim().split(/\s+/).slice(1).join(' ')).filter(Boolean) }
      }
      case 'resume': await up({ on, id }); return { resumed: true }
      case 'pause': await docker('stop -t 5'); return { paused: true }
      case 'stop': await docker('stop -t 5'); return { stopped: id }
      case 'rm': await docker('rm -f'); return { removed: id }
      default: throw new HttpError(409, 'This needs OpenHut Cloud. The agent runs on your own computer.')
    }
  },
}

async function inside({ on, id, command, stdin, timeoutMs = LIMIT_MS, max }: { on: string; id: string; command: string } & Partial<Run>): Promise<Ran> {
  const box = `openhut-${id}`
  const limit = Math.min(timeoutMs, LIMIT_MS)
  const script = `umask 077; mkdir -p home && export HOME="$PWD/home" || exit 1\n${command}`
  const end = `OPENHUT_${newToken('end')}`
  const start = `[ "$(docker inspect -f '{{.State.Running}}' ${box} 2>/dev/null)" = true ] || { echo openhut-down; exit ${DOWN}; }
exec docker exec -i -w "$HOME/openhut/${id}" ${box} timeout -k 5 ${limit / 1000} sh -c`
  const host = stdin === undefined ? `${start} 'eval "$(cat)"' <<'${end}'\n${script}\n${end}\n` : `${start} ${quoted(script)}`
  const once = async () => {
    const at = Date.now()
    const ran = await ssh.run({ on, script: host, stdin, timeoutMs: limit + GRACE_MS, max })
    return { ...ran, timedOut: ran.timedOut || ((ran.code === 124 || ran.code === 137) && Date.now() - at >= limit) }
  }
  const ran = await once()
  if (ran.code !== DOWN || ran.output !== 'openhut-down\n') return ran
  await up({ on, id })
  return once()
}

function up({ on, id }: { on: string; id: string }): Promise<void> {
  const going = starting.get(id) ?? start({ on, id }).finally(() => starting.delete(id))
  starting.set(id, going)
  return going
}

async function start({ on, id }: { on: string; id: string }): Promise<void> {
  const box = `openhut-${id}`
  const { output, code } = await ssh.run({ on, script: `umask 077; d="$HOME/openhut/${id}"; mkdir -p "$d" || exit 1
[ "$(docker inspect -f '{{.State.Running}}' ${box} 2>/dev/null)" = true ] && exit 0
u="$(id -u):$(id -g)"; case "$(docker info -f '{{.SecurityOptions}}' 2>/dev/null)" in *rootless*) u=0:0;; esac
docker rm ${box} >/dev/null 2>&1
docker run -d --name ${box} --hostname ${id} --label openhut.agent=${id} --init --restart no --user "$u" --read-only --tmpfs /tmp:rw,nosuid,size=256m \
  --cap-drop ALL --security-opt no-new-privileges --pids-limit 512 --log-driver none -e HOME="$d/home" -e USER=agent -v "$d:$d:Z" -w "$d" --entrypoint sleep ${config.computerImage} infinity 2>&1` })
  if (code !== 0) throw new HttpError(502, `OpenHut couldn't start this agent's container on ${on}: ${output.trim().split('\n').at(-1) || 'Docker gave no reason'}`)
}

async function keyFile(): Promise<string> {
  const org = orgScope.current()
  if (!settings.sshKey()) {
    if (!making.has(org)) making.set(org, makeKey().finally(() => making.delete(org)))
    await making.get(org)
  }
  const path = `${dir()}/key`
  mkdirSync(dir(), { recursive: true, mode: 0o700 })
  if (!existsSync(path)) writeFileSync(path, settings.sshKey()!, { mode: 0o600 })
  return path
}

async function makeKey(): Promise<void> {
  const path = `${config.dataDir}/${newId('key')}`
  await promisify(execFile)('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', 'openhut', '-f', path])
  await settings.setSshKey(await readFile(path, 'utf8'))
  await Promise.all([rm(path), rm(`${path}.pub`)])
}
