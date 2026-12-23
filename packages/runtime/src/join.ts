import { cpSync, readFileSync, statfsSync, writeFileSync } from 'node:fs'
import { createWebSocketStream, WebSocket } from 'ws'
import { computers } from './computers/computers.ts'
import { config } from './config.ts'
import { LINK_REFUSED, LINK_TAKEN, PROTOCOL, type Hello } from './contract.ts'
import { RESOLV } from './host.ts'
import { boot, serve } from './serve.ts'
import { errorText } from './util.ts'

const BEAT_MS = 45_000
const REPORT_MS = 60_000
const MAX_WAIT_MS = 30_000
const REFUSED_WAIT_MS = 5 * 60_000
const MAX_MESSAGE = 64 << 20
const CALL = /^call_[\w-]{16,64}$/
const working = new Set<Promise<void>>()
let link: WebSocket | undefined
let leaving = false
let tries = 0

export async function join(): Promise<void> {
  cpSync(new URL('../install', import.meta.url), `${config.data}/install`, { recursive: true })
  writeFileSync(RESOLV, 'nameserver 1.1.1.1\n')
  await boot()
  process.once('SIGTERM', () => void leave())
  connect()
}

function connect(): void {
  const socket = link = dial('/connect/link')
  let alive = setTimeout(() => socket.terminate(), BEAT_MS)
  const beat = () => {
    clearTimeout(alive)
    alive = setTimeout(() => socket.terminate(), BEAT_MS)
  }
  const report = setInterval(() => void hello(socket), REPORT_MS)
  socket.on('open', () => void hello(socket))
  socket.on('ping', beat)
  socket.on('message', (data) => {
    tries = 0
    const call = callIn(String(data))
    if (call === '') return welcomed()
    if (call && !leaving) answer(call)
  })
  socket.on('error', (err) => console.error(`link: ${err.message}`))
  socket.on('close', (code) => {
    clearTimeout(alive)
    clearInterval(report)
    if (leaving) return
    const shutOut = code === LINK_REFUSED || code === LINK_TAKEN
    if (code === LINK_REFUSED) void stopBots()
    setTimeout(connect, shutOut ? REFUSED_WAIT_MS : Math.min(MAX_WAIT_MS, 500 * 2 ** tries++) * (0.5 + Math.random() / 2))
  })
}

function answer(call: string): void {
  const socket = dial(`/connect/calls/${call}`)
  const done = new Promise<void>((resolve) => socket.once('close', () => resolve()))
  working.add(done)
  void done.then(() => working.delete(done))
  serve(createWebSocketStream(socket, { allowHalfOpen: true }))
}

async function hello(socket: WebSocket): Promise<void> {
  const { gvisor = false } = await computers.health(config.image).catch(() => ({ gvisor: false }))
  const { bavail, bsize } = statfsSync(config.data)
  const said: Hello = { protocol: PROTOCOL, setup: config.setup, build: config.build, freeGb: Math.floor(bavail * bsize / 2 ** 30), gvisor, ...leaving && { leaving } }
  if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(said))
}

async function leave(): Promise<void> {
  leaving = true
  console.log(`leaving, ${working.size} calls running`)
  if (link) await hello(link).catch(() => undefined)
  link?.close()
  await Promise.allSettled([...working])
  process.exit(0)
}

async function stopBots(): Promise<void> {
  console.error('This computer was removed from OpenHut, so its bots are stopped.')
  for (const { id, running } of await computers.list().catch(() => [])) if (running) await computers.set(id, 'stopped').catch((err: unknown) => console.error(`stop: ${errorText(err)}`))
}

function dial(path: string): WebSocket {
  return new WebSocket(`${config.server!.replace(/^http/, 'ws')}${path}`, { headers: { authorization: `Bearer ${readFileSync(config.key, 'utf8').trim()}` }, maxPayload: MAX_MESSAGE, handshakeTimeout: 15_000 })
}

function welcomed(): void {
  writeFileSync(config.readyFile, '')
}

function callIn(text: string): string | undefined {
  try {
    const { call } = JSON.parse(text) as { call?: unknown }
    return typeof call === 'string' && (call === '' || CALL.test(call)) ? call : undefined
  } catch {
    return undefined
  }
}
