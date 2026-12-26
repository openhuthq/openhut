import { randomBytes } from 'node:crypto'
import { duplexPair, type Duplex } from 'node:stream'
import { createWebSocketStream, type WebSocket } from 'ws'
import * as z from 'zod/mini'
import { LINK_REFUSED, LINK_TAKEN } from '@openhut/runtime/contract.ts'

const PING_MS = 15_000
const ANSWER_MS = 15_000
const UPDATING_MS = 3 * 60_000
const FULL_GB = 5
const Hello = z.object({ protocol: z.number(), setup: z.number(), build: z.string().check(z.maxLength(80)), freeGb: z.number(), gvisor: z.boolean(), leaving: z.optional(z.boolean()) })
const links = new Map<string, Link>()
const left = new Map<string, number>()
const calls = new Map<string, { computerId: string; take: (socket: WebSocket) => void }>()

// The connections computers keep open to this server. Nothing here reaches out to them: a call asks the computer to dial back.
export const link = {
  hello: (computerId: string): Hello | undefined => links.get(computerId)?.hello,
  up(computerId: string): boolean {
    const hello = links.get(computerId)?.hello
    return !!hello && !hello.leaving
  },
  updating: (computerId: string): boolean => Date.now() - (left.get(computerId) ?? 0) < UPDATING_MS,
  full: (computerId: string): boolean => (links.get(computerId)?.hello?.freeGb ?? FULL_GB) < FULL_GB,

  hold({ computerId, socket, onHello, onGone }: { computerId: string; socket: WebSocket; onHello: (first: boolean) => void; onGone: () => void }): void {
    links.get(computerId)?.socket.close(LINK_TAKEN)
    const mine: Link = { socket }
    links.set(computerId, mine)
    let alive = true
    const beat = setInterval(() => {
      if (!alive) return socket.terminate()
      alive = false
      socket.ping()
    }, PING_MS)
    socket.on('pong', () => { alive = true })
    socket.on('error', () => socket.terminate())
    socket.on('message', (data) => {
      const hello = helloIn(String(data))
      if (!hello || links.get(computerId) !== mine) return
      const first = !mine.hello
      mine.hello = hello
      if (hello.leaving) left.set(computerId, Date.now())
      else left.delete(computerId)
      if (first) socket.send(JSON.stringify({ call: '' }))
      onHello(first)
    })
    socket.once('close', () => {
      clearInterval(beat)
      if (links.get(computerId) !== mine) return
      links.delete(computerId)
      onGone()
    })
  },

  take({ computerId, call, socket }: { computerId: string; call: string; socket: WebSocket }): void {
    const waiting = calls.get(call)
    if (waiting?.computerId !== computerId) return socket.close()
    calls.delete(call)
    waiting.take(socket)
  },

  open(computerId: string): Duplex {
    const [mine, theirs] = duplexPair()
    const call = `call_${randomBytes(18).toString('base64url')}`
    const drop = () => {
      clearTimeout(late)
      calls.delete(call)
      mine.destroy()
      theirs.destroy()
    }
    const late = setTimeout(drop, ANSWER_MS)
    theirs.on('error', drop)
    mine.once('close', drop)
    calls.set(call, {
      computerId,
      take(socket) {
        clearTimeout(late)
        const stream = createWebSocketStream(socket, { allowHalfOpen: true })
        stream.on('error', drop)
        mine.once('close', () => socket.close())
        theirs.pipe(stream, { end: false })
        stream.pipe(theirs)
      },
    })
    links.get(computerId)!.socket.send(JSON.stringify({ call }))
    return mine
  },

  refuse(computerId: string): void {
    links.get(computerId)?.socket.close(LINK_REFUSED)
    left.delete(computerId)
  },
}

function helloIn(text: string): Hello | undefined {
  try {
    return z.safeParse(Hello, JSON.parse(text)).data
  } catch {
    return undefined
  }
}

type Hello = z.output<typeof Hello>
type Link = { socket: WebSocket; hello?: Hello }
