import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs'
import { botComputer, type BoxFiles } from './bot-computer.ts'
import { browserControl, POLICY_FILE, policyOf } from './browser.ts'
import { config } from '../config.ts'
import { BOT_USER, conf, home, ID, RESOLV, TMP_MIB, writeIfChanged } from '../host.ts'
import { computers } from '../computers/computers.ts'
import { firewall } from '../computers/firewall.ts'
import type { ComputerSpec, ComputerState } from '../computers/computer.ts'
import { BOT_BOX } from '@openhut/common/bots/box.ts'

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

  async processes(id: string): Promise<{ processes: string[] }> {
    const made = await computerOf(id)
    return { processes: made?.running ? await computers.processes(id) : [] }
  },

  async remove(id: string, trash = false): Promise<{ removed: string }> {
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

async function changed({ id, net, files, browser: on, running, force, restart }: Desired): Promise<Change> {
  botComputer.writeConf(id, files)
  writeIfChanged(`${conf(id)}/${POLICY_FILE}`, policyOf(id))
  const want = specOf({ id, net, browser: on })
  const made = await computerOf(id)
  const recreate = !made || outdated({ made, want })
  if (!restart && !force && running && made?.running && recreate) return 'pending'
  if (recreate) {
    await firewall.require()
    if (on && !computers.hasBrowser()) throw new Error("agent-browser isn't installed on this server; run the installer again")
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

function specOf({ id, net, browser: on }: { id: string; net: number; browser: boolean }): ComputerSpec {
  const bot = botComputer.spec(id)
  return {
    ...bot, id, image: config.image, cpus: BOT_BOX.cpus, memoryMib: on ? BOT_BOX.computerMemoryMib : BOT_BOX.memoryMib, user: BOT_USER,
    mounts: [{ host: RESOLV, guest: '/etc/resolv.conf', readOnly: true }, ...bot.mounts, ...(on ? browserControl.mounts(id) : [])],
    tmpfs: [{ guest: '/tmp', sizeMib: on ? 1024 : TMP_MIB }],
    labels: { ...bot.labels, 'openhut.computer': on ? 'on' : 'off' },
    net,
  }
}

export type Change = 'created' | 'started' | 'restarted' | 'stopped' | 'paused' | 'pending' | 'none'
type Desired = { id: string; net: number; files: BoxFiles; browser: boolean; running: boolean; force: boolean; restart: boolean }
