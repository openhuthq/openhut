import { mkdirSync, readdirSync } from 'node:fs'
import type { Duplex } from 'node:stream'
import { computer } from './computer.ts'
import { checkFence, commands, type Command } from './commands.ts'
import { DiskTooSmall } from './sandbox/sandbox.ts'
import { config } from './config.ts'
import { firewall } from './network/firewall.ts'
import { ID } from './network/ports.ts'
import { errorText, isRecord } from './util.ts'

const MAX_REQUEST = 1 << 20
const queues = new Map<string, Promise<unknown>>()

export async function boot(): Promise<void> {
  for (const dir of [`${config.data}/agents`, `${config.data}/agent-conf`]) mkdirSync(dir, { recursive: true, mode: 0o700 })
  computer.freeAll(readdirSync(`${config.data}/agent-conf`).filter((name) => ID.test(name)))
  firewall.watch()
  void checkFence()
}

export function serve(sock: Duplex) {
  let buf = ''
  const read = (chunk: string | Buffer) => {
    buf += chunk
    const end = buf.indexOf('\n')
    if (end < 0 && buf.length <= MAX_REQUEST) return
    sock.off('data', read)
    sock.pause()
    if (end < 0 || end > MAX_REQUEST) {
      sock.end(JSON.stringify({ ok: false, error: 'request too large' }))
      return
    }
    Promise.resolve(buf.slice(0, end))
      .then((line) => dispatch({ sock, line, rest: buf.slice(end + 1) }))
      .then(
        (reply) => reply && sock.end(JSON.stringify({ ok: true, ...reply })),
        (e) => sock.end(JSON.stringify({ ok: false, error: errorText(e).slice(0, 2000), ...e instanceof DiskTooSmall && { diskTooSmall: true } })),
      )
  }
  sock.setEncoding('utf8')
  sock.on('data', read)
  sock.on('error', () => {})
}

async function dispatch({ sock, line, rest }: { sock: Duplex; line: string; rest: string }): Promise<object | undefined> {
  const value: unknown = JSON.parse(line)
  if (!isRecord(value) || typeof value.cmd !== 'string' || !Object.hasOwn(commands, value.cmd)) throw new Error(`unknown command ${String(isRecord(value) ? value.cmd : value)}`)
  const command: Command = commands[value.cmd as keyof typeof commands]
  const request: Record<string, unknown> = command.parse(value)
  const id = typeof request.id === 'string' ? request.id : undefined
  const queue = (work: () => Promise<unknown>) => (id && !command.now ? enqueue(id, work) : work())
  const run = command.run as (request: object, stream: { sock: Duplex; rest: string }) => Promise<object | undefined>
  if (command.stream) return run(request, { sock, rest })
  const body = command.body === undefined ? undefined : await restOf({ sock, rest, limit: command.body })
  return queue(() => run(body === undefined ? request : { ...request, body }, { sock, rest })) as Promise<object | undefined>
}

function enqueue<T>(id: string, work: () => Promise<T>): Promise<T> {
  const next = (queues.get(id) ?? Promise.resolve()).catch(() => {}).then(work)
  queues.set(id, next)
  next
    .finally(() => {
      if (queues.get(id) === next) queues.delete(id)
    })
    .catch(() => {})
  return next
}

function restOf({ sock, rest, limit }: { sock: Duplex; rest: string; limit: number }): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = rest
    const done = () => {
      const line = body.split('\n')[0]!
      if (line.length > limit) return reject(new Error('the request is too large'))
      resolve(line)
    }
    if (rest.includes('\n')) return done()
    sock.on('data', (chunk: string) => {
      body += chunk
      if (chunk.includes('\n')) {
        sock.off('end', done)
        return done()
      }
      if (body.length > limit) {
        sock.off('end', done)
        sock.pause()
        reject(new Error('the request is too large'))
      }
    })
    sock.on('end', done)
    sock.resume()
  })
}

