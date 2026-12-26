import { steelSlot } from './steel-slot.ts'
import { execFile } from 'node:child_process'
import { createInterface } from 'node:readline'
import type { Duplex } from 'node:stream'
import { promisify } from 'node:util'
import { WebSocket } from 'ws'
import { SETUP } from './contract.ts'
import { config } from './config.ts'

const runFile = promisify(execFile)
const PROFILES = '/data/browser-profiles'
const COMMAND_TIMEOUT_MS = 60_000
const MAX_OUTPUT = 40_000

const slot = steelSlot()
let current: string | undefined

type SteelReply = { id?: string; error?: string; message?: string }

function steelRoot(): string {
  if (config.server && config.setup < SETUP) throw new Error('Reconnect this computer from Settings to update its browser protection.')
  if (!config.steelUrl) throw new Error('Browser isn\'t set up on this computer.')
  return config.steelUrl.replace(/\/$/, '')
}

function wsOf(baseUrl: string): string {
  const url = new URL(baseUrl)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  url.pathname = '/'
  url.search = ''
  return url.toString()
}

function browserEnv(): NodeJS.ProcessEnv {
  const { PATH, HOME, TMPDIR, XDG_RUNTIME_DIR, AGENT_BROWSER_SOCKET_DIR } = process.env
  return { PATH, HOME, TMPDIR, XDG_RUNTIME_DIR, AGENT_BROWSER_SOCKET_DIR, AGENT_BROWSER_CONTENT_BOUNDARIES: '1', AGENT_BROWSER_NO_VERSION_CHECK: '1' }
}

export const localBrowser = {
  available: () => !!config.steelUrl,

  async open({ id }: { id: string }): Promise<{ sessionId: string }> {
    const root = steelRoot()
    await slot.acquire()
    try {
      const res = await fetch(`${root}/v1/sessions`, {
        method: 'POST',
        headers: { 'x-openhut': '1', 'content-type': 'application/json' },
        body: JSON.stringify({ userDataDir: `${PROFILES}/${id}`, persist: true }),
        signal: AbortSignal.timeout(30_000),
      })
      const json = await res.json().catch(() => ({})) as SteelReply
      if (!res.ok || !json.id) throw new Error(json.message || json.error || `Steel answered ${res.status}.`)
      current = json.id
      return { sessionId: json.id }
    } catch (err) {
      slot.release()
      throw err
    }
  },

  async close({ sessionId }: { sessionId: string }): Promise<{ closed: true }> {
    if (current !== sessionId) return { closed: true }
    current = undefined
    const root = steelRoot()
    void runFile(config.agentBrowser, ['--session', sessionId, 'close'], { timeout: 5_000, env: browserEnv() }).catch(() => undefined)
    try {
      const res = await fetch(`${root}/v1/sessions/${encodeURIComponent(sessionId)}/release`, { method: 'POST', headers: { 'x-openhut': '1', 'content-type': 'application/json' }, signal: AbortSignal.timeout(15_000) })
      if (!res.ok && res.status !== 404) throw new Error(`Steel release answered ${res.status}.`)
    } finally {
      slot.release()
    }
    return { closed: true }
  },

  async run({ sessionId, args }: { sessionId: string; args: string[] }): Promise<{ text: string; isError: boolean }> {
    if (sessionId !== current) throw new Error('This browser session has ended.')
    const cdpUrl = wsOf(steelRoot())
    try {
      const { stdout, stderr } = await runFile(config.agentBrowser, ['--session', sessionId, '--cdp', cdpUrl, ...args], {
        timeout: COMMAND_TIMEOUT_MS,
        maxBuffer: MAX_OUTPUT * 2,
        env: browserEnv(),
      })
      const combined = `${stdout}${stderr ? `\n${stderr}` : ''}`.trim()
      return { text: combined.slice(0, MAX_OUTPUT) || 'Done.', isError: false }
    } catch (err) {
      const detail = err as { stdout?: string; stderr?: string; message?: string }
      const out = `${detail.stdout ?? ''}\n${detail.stderr ?? ''}`.trim() || detail.message || 'The browser command failed.'
      return { text: out.slice(0, MAX_OUTPUT), isError: true }
    }
  },

  async view({ interactive }: { interactive: boolean }): Promise<{ html: string }> {
    const root = steelRoot()
    const flag = interactive ? 'true' : 'false'
    const res = await fetch(`${root}/v1/sessions/debug?interactive=${flag}&showControls=${flag}`, { headers: { 'x-openhut': '1' }, signal: AbortSignal.timeout(10_000) })
    if (!res.ok) throw new Error(`Steel live view answered ${res.status}.`)
    const html = (await res.text()).replace(/const baseWsUrl = '[^']*';/, "const baseWsUrl = new URL('./cast', location.href).href.replace(/^http/, 'ws');")
    return { html }
  },

  async cast({ sock, sessionId, query }: { sock: Duplex; sessionId: string; query: string }): Promise<undefined> {
    if (sessionId !== current) throw new Error('This browser session has ended.')
    const url = new URL('/v1/sessions/cast', wsOf(steelRoot()))
    if (query) url.search = query.startsWith('?') ? query : `?${query}`
    const upstream = new WebSocket(url, { headers: { 'x-openhut-session': sessionId } })
    const done = () => {
      if (upstream.readyState === WebSocket.OPEN || upstream.readyState === WebSocket.CONNECTING) upstream.close()
      sock.destroy()
    }
    upstream.on('message', (data: Buffer, binary: boolean) => {
      if (!sock.destroyed) sock.write(`${JSON.stringify({ bin: binary, data: Buffer.from(data).toString('base64') })}\n`)
    })
    upstream.on('close', done)
    upstream.on('error', done)
    createInterface({ input: sock }).on('line', (line) => {
      try {
        const frame = JSON.parse(line) as { bin?: boolean; data?: string }
        if (typeof frame.data === 'string' && upstream.readyState === WebSocket.OPEN) {
          upstream.send(Buffer.from(frame.data, 'base64'), { binary: !!frame.bin })
        }
      } catch {}
    })
    sock.on('close', done)
    sock.on('error', done)
    return undefined
  },
}
