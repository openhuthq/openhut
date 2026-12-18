import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { readFile, rm } from 'node:fs/promises'
import { BlockList, isIP } from 'node:net'
import { promisify } from 'node:util'
import { SSH_ADDRESS } from '@openhut/common/agents/agent.ts'
import { config } from './config.ts'
import { HttpError, messageOf } from './http-error.ts'
import { checkedAddress } from './network.ts'
import { orgScope } from './org-scope.ts'
import { newId } from './secrets.ts'
import { settings } from './settings.ts'

const LIMIT_MS = 600_000
const MAX_OUTPUT = 60_000
const MAX_FILE = 140 << 20
const quoted = (text: string): string => `'${text.replaceAll('\'', '\'\\\'\'')}'`
const dir = (): string => `${config.dataDir}/ssh/${orgScope.current()}`
const making = new Map<string, Promise<void>>()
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
    if (!user || !host) throw new HttpError(400, 'Write the address like ubuntu@203.0.113.7.', { param: 'ssh' })
    const ip = await checkedAddress(host).catch((err: unknown) => { throw new HttpError(400, `OpenHut can't reach ${host}: ${messageOf(err)}`, { param: 'ssh' }) })
    if (config.cloud && INSIDE.check(ip, isIP(ip) === 6 ? 'ipv6' : 'ipv4')) throw new HttpError(400, `${host} is a private address. Use one that OpenHut Cloud can reach from the internet.`, { param: 'ssh' })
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
    }, Math.min(timeoutMs, LIMIT_MS))
    const code = await new Promise<number>((resolve, reject) => child.on('error', reject).on('close', (exit) => resolve(exit ?? -1))).finally(() => clearTimeout(timer))
    if (code === 255 && said.includes('Permission denied')) throw new HttpError(409, `${on} doesn't have OpenHut's key yet. Run step 1 there as ${user}, then try again.`, { param: 'ssh' })
    if (code === 255 && !/^pid /m.test(said)) throw new HttpError(503, `OpenHut can't reach ${on}: ${said.trim().split('\n').at(-1) || 'the connection closed'}`)
    return { output, code, timedOut }
  },
  async answer({ on, request, body = '' }: { on: string; request: Record<string, unknown>; body?: string }): Promise<object> {
    const id = String(request.id)
    const path = quoted(String(request.path))
    const paths = (request.paths as string[] | undefined ?? []).map(quoted).join(' ')
    const run = (command: string, more: Partial<Run> = {}) => ssh.run({ on, script: `umask 077; d="$HOME/openhut/${id}"; mkdir -p "$d/home" && cd "$d" && export HOME="$d/home" || exit 1\n${command}`, ...more })
    const save = async (command: string, stdin?: string) => { if ((await run(command, { stdin })).code !== 0) throw new HttpError(502, `OpenHut couldn't save files on ${on}. Check its free space.`) }
    switch (request.cmd) {
      case 'exec': return run(`. ./env.sh; cd; (${String(request.command)}\n) 2>&1`, { timeoutMs: request.timeoutMs as number | undefined })
      case 'apply': await save(`printf %s ${quoted((request.files as Record<string, string>)['env.sh'] ?? '')} > env.sh`); return { applied: id, change: 'none' }
      case 'write': await save(`mkdir -p "$(dirname ${path})" && base64 -d > ${path}`, body); return { path: request.path }
      case 'delete': await save(`rm -rf -- ${paths}`); return { removed: request.paths }
      case 'read': {
        const { output, code } = await run(`[ -f ${path} ] && base64 < ${path}`, { max: MAX_FILE })
        return { body: code === 0 ? output.replace(/\s/g, '') : null }
      }
      case 'stat': {
        const { output } = await run(`for f in ${paths}; do [ -f "$f" ] && echo "$(wc -c < "$f") $f"; done; true`)
        return { files: [...output.matchAll(/^\s*(\d+) (.+)$/gm)].map(([, size, name]) => ({ path: name, size: Number(size) })) }
      }
      case 'resume': return { resumed: true }
      case 'pause': return { paused: true }
      case 'stop': return { stopped: id }
      case 'rm': return { removed: id }
      case 'top': return { processes: [] }
      default: throw new HttpError(409, 'This needs a Cloud computer. The agent runs over SSH.')
    }
  },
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
