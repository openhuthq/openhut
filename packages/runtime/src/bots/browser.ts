import { existsSync } from 'node:fs'
import type { Duplex } from 'node:stream'
import { createInterface } from 'node:readline'
import { config, installed } from '../config.ts'
import { conf, writeIfChanged } from '../host.ts'
import { computers } from '../computers/computers.ts'
import type { Exec, Mount } from '../computers/computer.ts'
import { isRecord, jsonOrUndefined } from '../util.ts'

export const POLICY_FILE = 'browser-policy.json'
export const FREE_POLICY = `${JSON.stringify({ default: 'allow' })}\n`
export const HELD_POLICY = `${JSON.stringify({ default: 'deny', allow: ['snapshot', 'url', 'title', 'gettext', 'screenshot', 'tab_list', 'stream_status', 'wait'] })}\n`
export const PAUSE_LEASE_MS = 180_000

const DIR = installed('computer')
const PING_MS = 10_000
const PASSED = new Set(['tabs', 'url', 'closed'])
const paused = new Map<string, NodeJS.Timeout>()

export const browserControl = {
  mounts(id: string): Mount[] {
    return [
      { host: config.agentBrowser, guest: '/usr/local/lib/agent-browser', readOnly: true },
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
    if (on) paused.set(id, setTimeout(() => void browserControl.pause({ id, on: false }).catch(() => undefined), PAUSE_LEASE_MS))
    if (existsSync(conf(id))) writeIfChanged(`${conf(id)}/${POLICY_FILE}`, policyOf(id))
    await computers.sync?.(id)
    return { paused: on }
  },

  async events({ sock, id, running }: { sock: Duplex; id: string; running: boolean }): Promise<undefined> {
    if (!running) {
      sock.end(`${JSON.stringify({ type: 'closed' })}\n`)
      return undefined
    }
    relay({ sock, bridge: await computers.browserEvents(id) })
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
