import type { Duplex } from 'node:stream'
import { BOT_HOME } from '@openhut/common/threads/thread.ts'
import { botComputer, ENV_GUEST } from './bots/bot-computer.ts'
import { bots } from './bots/bots.ts'
import { browserControl } from './bots/browser.ts'
import { config } from './config.ts'
import { kindOf, MAX_FILE_BASE64, type Kind } from './files/files.ts'
import { ID } from './host.ts'
import { computers } from './computers/computers.ts'
import { firewall } from './computers/firewall.ts'

const MAX_LISTED = 200
const MAX_COMMAND = 100_000
const MAX_OUTPUT = 60_000
const MAX_EXEC_MS = 170_000
const READABLE: Kind[] = ['skill', 'file', 'upload', 'cache']
const WRITABLE: Kind[] = ['skill', 'upload']
const REMOVABLE: Kind[] = ['upload', 'skill-folder']

export const commands = {
  health: {
    parse: () => ({}),
    run: async () => ({
      firewall: await firewall.recent(), ...await computers.health(config.image),
      features: { browser: computers.hasBrowser() },
    }),
  },
  ps: {
    parse: () => ({}),
    run: async () => ({ states: await bots.states() }),
  },
  address: {
    parse: (v: Fields) => ({ id: botId(v.id) }),
    run: async ({ id }: { id: string }) => ({ url: await computers.address?.(id) ?? null }),
  },
  expose: {
    parse: (v: Fields) => ({ id: botId(v.id), port: portOf(v.port) }),
    run: async ({ id, port }: { id: string; port: number }) => ({ url: await computers.expose?.(id, port) ?? null }),
  },
  cost: {
    parse: (v: Fields) => ({ id: botId(v.id) }),
    run: async ({ id }: { id: string }) => await computers.cost?.(id) ?? { usd: 0 },
  },
  apply: {
    parse: (v: Fields) => ({ id: botId(v.id), net: netOf(v.net), files: botComputer.validateFiles(v.files), browser: v.browser === true, running: v.running === true, force: v.force === true, restart: v.restart !== false }),
    run: bots.apply,
  },
  stop: {
    parse: (v: Fields) => ({ id: botId(v.id) }),
    run: ({ id }: { id: string }) => bots.stop(id),
  },
  pause: {
    parse: (v: Fields) => ({ id: botId(v.id) }),
    run: ({ id }: { id: string }) => bots.pause(id),
  },
  resume: {
    parse: (v: Fields) => ({ id: botId(v.id) }),
    run: ({ id }: { id: string }) => bots.resume(id),
  },
  top: {
    parse: (v: Fields) => ({ id: botId(v.id) }),
    run: ({ id }: { id: string }) => bots.processes(id),
  },
  rm: {
    parse: (v: Fields) => ({ id: botId(v.id), trash: v.trash === true }),
    run: ({ id, trash }: { id: string; trash: boolean }) => bots.remove(id, trash),
  },
  skills: {
    parse: (v: Fields) => ({ id: botId(v.id) }),
    run: ({ id }: { id: string }) => computers.files.skills(id),
  },
  read: {
    parse: (v: Fields) => ({ id: botId(v.id), path: pathOf({ value: v.path, kinds: READABLE }) }),
    run: async ({ id, path }: { id: string; path: string }) => ({ body: (await computers.files.read({ id, path }))?.toString('base64') ?? null }),
  },
  write: {
    parse: (v: Fields) => ({ id: botId(v.id), path: pathOf({ value: v.path, kinds: WRITABLE }), create: v.create === true, body: Buffer.from(bodyOf(v.body), 'base64') }),
    run: async (file: { id: string; path: string; body: Buffer; create: boolean }) => ({ path: await computers.files.write(file) }),
  },
  delete: {
    parse: (v: Fields) => ({ id: botId(v.id), paths: pathsOf({ value: v.paths, kinds: REMOVABLE }) }),
    run: async (files: { id: string; paths: string[] }) => ({ removed: await computers.files.delete(files) }),
  },
  stat: {
    parse: (v: Fields) => ({ id: botId(v.id), paths: pathsOf({ value: v.paths, kinds: ['file', 'upload'] }) }),
    run: async (files: { id: string; paths: string[] }) => ({ files: await computers.files.stat(files) }),
  },
  exec: {
    parse: (v: Fields) => ({ id: botId(v.id), command: commandOf(v.command), timeoutMs: timeoutOf(v.timeoutMs) }),
    run: async ({ id, command, timeoutMs }: { id: string; command: string; timeoutMs: number }) => {
      if (!await bots.isRunning(id)) throw new Error('the bot is not running')
      return shell({ id, command, timeoutMs })
    },
  },
  'computer-pause': {
    now: true,
    parse: (v: Fields) => ({ id: botId(v.id), on: v.on === true }),
    run: ({ id, on }: { id: string; on: boolean }) => browserControl.pause({ id, on }),
  },
  'computer-events': {
    now: true,
    parse: (v: Fields) => ({ id: botId(v.id) }),
    run: async ({ id }: { id: string }, sock: Duplex) => browserControl.events({ sock, id, running: await bots.isRunning(id) }),
  },
} satisfies Record<string, Command>

async function shell({ id, command, timeoutMs }: { id: string; command: string; timeoutMs: number }) {
  const run = await computers.exec({ id, command: ['sh', '-c', `. ${ENV_GUEST} 2>/dev/null; cd ${BOT_HOME} 2>/dev/null; (${command}) 2>&1`] })
  let output = ''
  run.stdout.setEncoding('utf8')
  run.stdout.on('data', (chunk: string) => { output = (output + chunk).slice(-MAX_OUTPUT) })
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    run.kill()
  }, timeoutMs)
  const code = await run.exit.catch(() => -1).finally(() => clearTimeout(timer))
  return { output, code, timedOut }
}

function bodyOf(value: unknown): string {
  if (typeof value !== 'string' || value.length > MAX_FILE_BASE64) throw new Error('the request is too large')
  return value
}

function commandOf(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.length > MAX_COMMAND) throw new Error('bad command')
  return value
}

function timeoutOf(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? Math.min(value, MAX_EXEC_MS) : MAX_EXEC_MS
}

function botId(value: unknown): string {
  if (typeof value !== 'string' || !ID.test(value)) throw new Error('bad bot id')
  return value
}

function portOf(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1024 || value > 65535) throw new Error('bad port')
  return value
}

function netOf(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 250) throw new Error('bad net')
  return value
}

function pathOf({ value, kinds }: { value: unknown; kinds: Kind[] }): string {
  const kind = kindOf(value)
  if (typeof value !== 'string' || !kind || !kinds.includes(kind)) throw new Error('bad path')
  return value
}

function pathsOf({ value, kinds }: { value: unknown; kinds: Kind[] }): string[] {
  if (!Array.isArray(value) || value.length > MAX_LISTED) throw new Error('bad paths')
  return value.map((each) => pathOf({ value: each, kinds }))
}

type Fields = Record<string, unknown>
export type Command = {
  parse: (value: Fields) => Record<string, unknown>
  run: (request: never, sock: Duplex) => Promise<object | undefined>
  now?: true
}
