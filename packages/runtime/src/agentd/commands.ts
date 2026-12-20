import type { Duplex } from 'node:stream'
import { BOT_HOME } from '@openhut/common/threads/thread.ts'
import { botBox, ENV_GUEST } from './bot-box.ts'
import { bots } from './bots.ts'
import { computer } from './computer.ts'
import { config } from './config.ts'
import { botHome, skillsFound, type Kind } from './home/home.ts'
import { MAX_FILE_BASE64 } from './home/uploads.ts'
import { box, scratchSpec } from './host.ts'
import { fenceLines, proveFence, type FenceReport } from './network/fence.ts'
import { firewall } from './network/firewall.ts'
import { ID, RESOLV } from './network/ports.ts'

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
      firewall: await firewall.recent(), image: config.image, ...await box.health(config.image),
      features: { browser: computer.installed() },
    }),
  },
  ps: {
    parse: () => ({}),
    run: async () => ({ states: await bots.states() }),
  },
  address: {
    parse: (v: Fields) => ({ id: botId(v.id) }),
    run: async ({ id }: { id: string }) => ({ url: await box.address?.(id) ?? null }),
  },
  expose: {
    parse: (v: Fields) => ({ id: botId(v.id), port: portOf(v.port) }),
    run: async ({ id, port }: { id: string; port: number }) => ({ url: await box.expose?.(id, port) ?? null }),
  },
  cost: {
    parse: (v: Fields) => ({ id: botId(v.id) }),
    run: async ({ id }: { id: string }) => await box.cost?.(id) ?? { usd: 0 },
  },
  apply: {
    parse: (v: Fields) => ({ id: botId(v.id), net: netOf(v.net), files: botBox.validateFiles(v.files), browser: v.browser === true, running: v.running === true, force: v.force === true, restart: v.restart !== false }),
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
    run: async ({ id }: { id: string }) => config.boatUrl ? skillsFound(await bots.skillsInside(id)) : botHome.skills(id),
  },
  read: {
    parse: (v: Fields) => ({ id: botId(v.id), path: pathOf({ value: v.path, kinds: READABLE }) }),
    run: async ({ id, path }: { id: string; path: string }) => ({ body: ((config.boatUrl ? await bots.readInside({ id, path, limit: botHome.limitOf(path) }) : null) ?? botHome.read({ id, path }))?.toString('base64') ?? null }),
  },
  write: {
    body: MAX_FILE_BASE64,
    parse: (v: Fields) => ({ id: botId(v.id), path: pathOf({ value: v.path, kinds: WRITABLE }), create: v.create === true }),
    run: async ({ id, path, body, create }: { id: string; path: string; body: string; create: boolean }) => {
      const bytes = Buffer.from(body, 'base64')
      if (!config.boatUrl) return { path: botHome.write({ id, path, create, body: bytes }) }
      if (!bytes.length || bytes.length > botHome.limitOf(path)) throw new Error('missing or oversized file')
      await bots.writeInside({ id, guest: path, body: bytes })
      return { path }
    },
  },
  delete: {
    parse: (v: Fields) => ({ id: botId(v.id), paths: pathsOf({ value: v.paths, kinds: REMOVABLE }) }),
    run: async ({ id, paths }: { id: string; paths: string[] }) => {
      const uploads = config.boatUrl ? [] : paths.filter((path) => botHome.kindOf(path) === 'upload')
      const removed = uploads.length ? botHome.removeUploads({ id, paths: uploads }) : []
      for (const guest of paths.filter((path) => !uploads.includes(path))) await bots.removeInside({ id, guest })
      return { removed: [...removed, ...paths.filter((path) => !uploads.includes(path))] }
    },
  },
  stat: {
    parse: (v: Fields) => ({ id: botId(v.id), paths: pathsOf({ value: v.paths, kinds: ['file', 'upload'] }) }),
    run: async ({ id, paths }: { id: string; paths: string[] }) => ({ files: config.boatUrl ? await statBoth({ id, paths }) : botHome.stat({ id, paths }) }),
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
    run: ({ id, on }: { id: string; on: boolean }) => computer.pause({ id, on }),
  },
  'computer-events': {
    stream: true,
    parse: (v: Fields) => ({ id: botId(v.id) }),
    run: async ({ id }: { id: string }, { sock }: Stream) => computer.events({ sock, id, running: await bots.isRunning(id) }),
  },
} satisfies Record<string, Command>

async function shell({ id, command, timeoutMs }: { id: string; command: string; timeoutMs: number }) {
  const run = await box.exec({ id, command: ['sh', '-c', `. ${ENV_GUEST} 2>/dev/null; cd ${BOT_HOME} 2>/dev/null; (${command}) 2>&1`] })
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
  const kind = botHome.kindOf(value)
  if (typeof value !== 'string' || !kind || !kinds.includes(kind)) throw new Error('bad path')
  return value
}

function pathsOf({ value, kinds }: { value: unknown; kinds: Kind[] }): string[] {
  if (!Array.isArray(value) || value.length > MAX_LISTED) throw new Error('bad paths')
  return value.map((each) => pathOf({ value: each, kinds }))
}

export function checkFence(): Promise<FenceReport> {
  const spec = scratchSpec({ id: 'fence', mounts: [{ host: RESOLV, guest: '/etc/resolv.conf', readOnly: true }], tmpfs: [{ guest: '/tmp', sizeMib: 16 }] })
  return proveFence({ box, spec }).then((report) => {
    for (const line of fenceLines(report)) (report.ok ? console.log : console.error)(line)
    return report
  })
}

type Fields = Record<string, unknown>
export type Stream = { sock: Duplex; rest: string }
export type Command = {
  parse: (value: Fields) => Record<string, unknown>
  run: (request: never, stream: Stream) => Promise<object | undefined>
  body?: number
  stream?: true
  now?: true
}

// Boat: the bot's files live in its box, a person's uploads on this disk, so look in both.
async function statBoth({ id, paths }: { id: string; paths: string[] }): Promise<{ path: string; size: number }[]> {
  const inBox = await bots.statInside({ id, paths })
  const found = new Set(inBox.map((file) => file.path))
  return [...inBox, ...botHome.stat({ id, paths: paths.filter((path) => !found.has(path)) })]
}
