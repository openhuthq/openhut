import { existsSync } from 'node:fs'
import { PassThrough, type Duplex } from 'node:stream'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { config } from './config.ts'
import { box, conf, writeIfChanged } from './host.ts'
import type { Exec, Mount } from './sandbox/sandbox.ts'
import { isRecord, jsonOrUndefined } from './util.ts'
import { AGENT_BOX } from '@openhut/common/agents/box.ts'

export const POLICY_FILE = 'browser-policy.json'
export const FREE_POLICY = `${JSON.stringify({ default: 'allow' })}\n`
export const HELD_POLICY = `${JSON.stringify({ default: 'deny', allow: ['snapshot', 'url', 'title', 'gettext', 'screenshot', 'tab_list', 'stream_status', 'wait'] })}\n`
export const PAUSE_LEASE_MS = 180_000

const AGENT_BROWSER = join(config.bin, 'agent-browser')
const DIR = fileURLToPath(new URL('../../../../install/computer', import.meta.url))
const STREAM_PORT = 9223
const PING_MS = 10_000
const PASSED = new Set(['tabs', 'url', 'closed'])
const paused = new Map<string, NodeJS.Timeout>()
const streams = new Map<string, string>()

export const computer = {
  memoryMib: AGENT_BOX.computerMemoryMib,
  tmpMib: 1024,

  installed(): boolean {
    return box.name === 'memory' || box.name === 'boat' || existsSync(AGENT_BROWSER)
  },

  async prepare(): Promise<void> {
    if (!computer.installed()) throw new Error("agent-browser isn't installed on this server; run the installer again")
  },

  mounts(id: string): Mount[] {
    return [
      { host: AGENT_BROWSER, guest: '/usr/local/lib/agent-browser', readOnly: true },
      { host: DIR, guest: '/opt/computer', readOnly: true },
      { host: `${DIR}/agent-browser.sh`, guest: '/usr/local/bin/agent-browser', readOnly: true },
      { host: `${conf(id)}/${POLICY_FILE}`, guest: `/opt/data/${POLICY_FILE}`, readOnly: true },
    ]
  },

  freeAll(ids: string[]): void {
    for (const timer of paused.values()) clearTimeout(timer)
    paused.clear()
    for (const id of ids) writeIfChanged(`${conf(id)}/${POLICY_FILE}`, FREE_POLICY)
  },

  async pause({ id, on }: { id: string; on: boolean }): Promise<{ paused: boolean }> {
    clearTimeout(paused.get(id))
    paused.delete(id)
    if (on) paused.set(id, setTimeout(() => void computer.pause({ id, on: false }).catch(() => undefined), PAUSE_LEASE_MS))
    if (existsSync(conf(id))) writeIfChanged(`${conf(id)}/${POLICY_FILE}`, policyOf(id))
    await box.sync?.(id)
    return { paused: on }
  },

  async events({ sock, id, running }: { sock: Duplex; id: string; running: boolean }): Promise<undefined> {
    if (!running) {
      sock.end(`${JSON.stringify({ type: 'closed' })}\n`)
      return undefined
    }
    const bridge = box.name === 'boat' ? await streamOf(id) : await box.exec({ id, command: ['node', '/opt/computer/bridge.mjs'], stdin: true })
    relay({ sock, bridge })
    return undefined
  },
}

export function policyOf(id: string): string {
  return paused.has(id) ? HELD_POLICY : FREE_POLICY
}

export function relay({ sock, bridge }: { sock: Duplex; bridge: Exec }): void {
  const ping = setInterval(() => bridge.stdin?.write('{"type":"ping"}\n'), PING_MS)
  createInterface({ input: bridge.stdout }).on('line', (line) => {
    const down = downLine(line)
    if (down) sock.write(`${down}\n`)
  })
  bridge.stdin?.on('error', () => undefined)
  bridge.exit.then(() => sock.end(), () => sock.destroy())
  sock.on('end', () => sock.destroy())
  sock.on('error', () => sock.destroy())
  sock.on('close', () => {
    clearInterval(ping)
    bridge.stdin?.end()
  })
  sock.resume()
}

async function streamOf(id: string): Promise<Exec> {
  const known = streams.get(id) ?? await box.expose!(id, STREAM_PORT, true)
  streams.set(id, known)
  const url = new URL(known)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  url.searchParams.set('pacing', 'ack')
  url.searchParams.set('maxFps', '1')
  const token = url.searchParams.get('_token')
  const bridge = socketExec(url, token ? { cookie: `_port_auth=${token}` } : undefined)
  void bridge.exit.then((failed) => { if (failed) streams.delete(id) })
  return bridge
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

export function downLine(line: string): string | undefined {
  const value = jsonOrUndefined(line)
  const message = isRecord(value) ? value : undefined
  if (typeof message?.type !== 'string') return undefined
  if (PASSED.has(message.type)) return line
  if (message.type === 'result') return JSON.stringify({ type: 'result', id: text(message.id, 64) })
  if (message.type !== 'command') return undefined
  const params = isRecord(message.params) ? message.params : {}
  return JSON.stringify({ type: 'command', id: text(message.id, 64), action: text(message.action, 40), url: text(params.url, 2048) })
}

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.slice(0, max) : ''
}
