import { mkdirSync, readdirSync } from 'node:fs'
import type { Duplex } from 'node:stream'
import { browserControl } from './bots/browser.ts'
import { commands, type Command } from './commands.ts'
import { config } from './config.ts'
import { MAX_FILE_BASE64 } from './files/files.ts'
import { ID } from './host.ts'
import { checkFence } from './computers/fence.ts'
import { firewall } from './computers/firewall.ts'
import { DiskTooSmall, NoStartsLeft } from './computers/computer.ts'
import { errorText, isRecord } from './util.ts'

const MAX_REQUEST = MAX_FILE_BASE64 + (1 << 20)
const PIECE = 512 << 10
const queues = new Map<string, Promise<unknown>>()

export async function boot(): Promise<void> {
  for (const dir of [`${config.data}/agents`, `${config.data}/agent-conf`]) mkdirSync(dir, { recursive: true, mode: 0o700 })
  browserControl.freeAll(readdirSync(`${config.data}/agent-conf`).filter((name) => ID.test(name)))
  firewall.watch()
  void checkFence()
}

export function serve(sock: Duplex) {
  let line = ''
  const read = (chunk: string) => {
    const end = chunk.indexOf('\n')
    line += end < 0 ? chunk : chunk.slice(0, end)
    if (end < 0 && line.length <= MAX_REQUEST) return
    sock.off('data', read)
    sock.pause()
    void dispatch({ sock, line }).then(
      (reply) => reply && finish(sock, { ok: true, ...reply }),
      (e) => finish(sock, { ok: false, error: errorText(e).slice(0, 2000), ...e instanceof DiskTooSmall && { diskTooSmall: true }, ...e instanceof NoStartsLeft && { noStartsLeft: true } }),
    )
  }
  sock.setEncoding('utf8')
  sock.on('data', read)
  sock.on('error', () => {})
}

// In pieces, because a server takes at most 1 MB in one WebSocket message.
function finish(sock: Duplex, reply: object): void {
  const body = Buffer.from(JSON.stringify(reply))
  for (let at = 0; at < body.length; at += PIECE) sock.write(body.subarray(at, at + PIECE))
  sock.end()
}

async function dispatch({ sock, line }: { sock: Duplex; line: string }): Promise<object | undefined> {
  if (line.length > MAX_REQUEST) throw new Error('the request is too large')
  const value: unknown = JSON.parse(line)
  if (!isRecord(value) || typeof value.cmd !== 'string' || !Object.hasOwn(commands, value.cmd)) throw new Error(`unknown command ${String(isRecord(value) ? value.cmd : value)}`)
  const command: Command = commands[value.cmd as keyof typeof commands]
  const request = command.parse(value)
  const run = () => command.run(request as never, sock)
  return typeof request.id === 'string' && !command.now ? enqueue(request.id, run) : run()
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
