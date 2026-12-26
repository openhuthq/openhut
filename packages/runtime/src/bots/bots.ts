import { rm } from 'node:fs/promises'
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs'
import { botComputer, type BoxFiles } from './bot-computer.ts'
import { config } from '../config.ts'
import { BOT_USER, conf, home, ID, RESOLV, TMP_MIB } from '../host.ts'
import { computers } from '../computers/computers.ts'
import { firewall } from '../computers/firewall.ts'
import type { ComputerSpec, ComputerState } from '../computers/computer.ts'
import { BOT_BOX } from '../contract.ts'

const TRASH = `${config.data}/trash`
const TRASH_MS = 30 * 24 * 60 * 60_000

export const bots = {
  async apply(want: Desired): Promise<{ applied: string; change: Change }> {
    return { applied: want.id, change: await changed(want) }
  },

  async stop(id: string): Promise<{ stopped: string }> {
    await computers.set(id, 'stopped')
    return { stopped: id }
  },

  async pause(id: string): Promise<{ paused: boolean }> {
    const made = await computerOf(id)
    if (!made?.running || made.paused) return { paused: !!made?.paused }
    await computers.set(id, 'paused')
    return { paused: true }
  },

  async resume(id: string): Promise<{ resumed: boolean }> {
    const made = await computerOf(id)
    if (!made) return { resumed: false }
    if (made.paused || !made.running) await run(id, made)
    return { resumed: true }
  },

  async remove(id: string, trash = false): Promise<{ removed: string }> {
    // A removed bot's saved logins must never go into the recoverable trash.
    // Leave the box in place on failure so sync can retry on reconnect.
    await rm(`${config.data}/browser-profiles/${id}`, { recursive: true, force: true, maxRetries: 3 })
    await computers.remove(id)
    if (trash) {
      const kept = `${TRASH}/${Date.now()}-${id}`
      mkdirSync(kept, { recursive: true, mode: 0o700 })
      for (const [from, name] of [[home(id), 'home'], [conf(id), 'conf']]) if (existsSync(from)) renameSync(from, `${kept}/${name}`)
    }
    rmSync(home(id), { recursive: true, force: true })
    rmSync(conf(id), { recursive: true, force: true })
    for (const old of existsSync(TRASH) ? readdirSync(TRASH) : []) if (Date.now() - Number(old.split('-')[0]) > TRASH_MS) rmSync(`${TRASH}/${old}`, { recursive: true, force: true })
    return { removed: id }
  },

  async states(): Promise<Record<string, string>> {
    return Object.fromEntries((await list()).map((each) => [each.id, stateText(each)]))
  },

  async isRunning(id: string): Promise<boolean> {
    return (await computerOf(id))?.running === true
  },
}

async function changed({ id, net, files, running, force, restart }: Desired): Promise<Change> {
  botComputer.writeConf(id, files)
  const want = specOf({ id, net })
  const made = await computerOf(id)
  const recreate = !made || outdated({ made, want })
  if (!restart && !force && running && made?.running && recreate) return 'pending'
  if (recreate) {
    await firewall.require()
    botComputer.makeHome(id)
    await computers.create(want)
    if (running) await computers.set(id, 'running')
    return 'created'
  }
  if (!running) {
    if (!made.running || made.paused) return 'none'
    await computers.set(id, 'paused')
    return 'paused'
  }
  if (made.paused || !made.running) {
    await run(id, made)
    return 'started'
  }
  if (!force) return 'none'
  await firewall.require()
  await computers.set(id, 'stopped')
  await computers.set(id, 'running')
  return 'restarted'
}

async function run(id: string, made: ComputerState) {
  if (!made.paused) await firewall.require()
  await computers.set(id, 'running')
}

async function list() {
  return (await computers.list()).filter((each) => ID.test(each.id))
}

async function computerOf(id: string) {
  return (await list()).find((each) => each.id === id)
}

function stateText({ running, paused, startedAt }: ComputerState) {
  if (paused) return 'paused'
  if (running) return 'running'
  return startedAt ? 'exited' : 'created'
}

function outdated({ made, want }: { made: ComputerState; want: ComputerSpec }) {
  return Object.entries(want.labels).some(([name, value]) => made.labels[name] !== value)
}

function specOf({ id, net }: { id: string; net: number }): ComputerSpec {
  const bot = botComputer.spec(id)
  return {
    ...bot, id, image: config.image, cpus: BOT_BOX.cpus, memoryMib: BOT_BOX.memoryMib, user: BOT_USER,
    mounts: [{ host: RESOLV, guest: '/etc/resolv.conf', readOnly: true }, ...bot.mounts],
    tmpfs: [{ guest: '/tmp', sizeMib: TMP_MIB }],
    labels: bot.labels,
    net,
  }
}

export type Change = 'created' | 'started' | 'restarted' | 'stopped' | 'paused' | 'pending' | 'none'
type Desired = { id: string; net: number; files: BoxFiles; running: boolean; force: boolean; restart: boolean }
