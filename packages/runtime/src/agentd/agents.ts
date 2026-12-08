import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { claudeCodeBox, type ClaudeCodeFiles } from '../harnesses/claude-code/agentd.ts'
import { codexBox, type CodexFiles } from '../harnesses/codex/agentd.ts'
import { hermesBox, type AgentFiles } from '../harnesses/hermes/agentd/index.ts'
import { browser, POLICY_FILE, policyOf } from './browser.ts'
import { config } from './config.ts'
import { AGENT_USER, box, conf, home, scratchSpec, TMP_MIB, writeIfChanged } from './host.ts'
import { firewall } from './network/firewall.ts'
import { ID, RESOLV } from './network/ports.ts'
import type { SandboxSpec, SandboxState } from './sandbox/sandbox.ts'
import { AGENT_BOX } from '@openhut/common/agents/box.ts'

const TRASH = `${config.data}/trash`
const TRASH_MS = 30 * 24 * 60 * 60_000
const GUEST = '/opt/data'

export const harnesses = { hermes: hermesBox, 'claude-code': claudeCodeBox, codex: codexBox }

export const agents = {
  async apply({ id, harness, net, files, browser: on, running, force, restart }: Desired): Promise<{ applied: string; change: Change }> {
    const runtime = harnesses[harness]
    const { promptsChanged } = runtime.writeConf(id, files as AgentFiles & ClaudeCodeFiles & CodexFiles)
    writeIfChanged(`${conf(id)}/${POLICY_FILE}`, policyOf(id))
    const want = specOf({ id, net, browser: on, harness })
    if (promptsChanged) await runtime.refreshPrompts(want)
    const made = await sandboxOf(id)
    const recreate = !made || outdated({ made, want })
    if (!restart && !force && running && made?.running && (recreate || stale(made))) return { applied: id, change: 'pending' }
    if (recreate) {
      await firewall.require()
      if (on) await browser.prepare()
      runtime.makeHome(id)
      await box.create(want)
      if (running) await start(id)
      return { applied: id, change: 'created' }
    }
    if (!running) {
      if (!made.running || made.paused) return { applied: id, change: 'none' }
      await box.set(id, 'paused')
      return { applied: id, change: 'paused' }
    }
    if (made.paused) {
      await box.set(id, 'running')
      return { applied: id, change: 'started' }
    }
    if (!made.running) {
      await firewall.require()
      await start(id)
      return { applied: id, change: 'started' }
    }
    if (!force && !stale(made)) return { applied: id, change: 'none' }
    await agents.restart(id)
    return { applied: id, change: 'restarted' }
  },

  async stop(id: string): Promise<{ stopped: string }> {
    await stop(id)
    return { stopped: id }
  },

  async restart(id: string): Promise<void> {
    await firewall.require()
    await stop(id)
    await start(id)
  },

  async pause(id: string): Promise<{ paused: boolean }> {
    const made = await sandboxOf(id)
    if (!made?.running || made.paused) return { paused: !!made?.paused }
    await box.set(id, 'paused')
    return { paused: true }
  },

  async resume(id: string): Promise<{ resumed: boolean }> {
    const made = await sandboxOf(id)
    if (!made) return { resumed: false }
    if (made.paused) await box.set(id, 'running')
    else if (!made.running) {
      await firewall.require()
      await start(id)
    }
    return { resumed: true }
  },

  async processes(id: string): Promise<{ processes: string[] }> {
    const made = await sandboxOf(id)
    return { processes: made?.running ? await box.processes(id) : [] }
  },

  async remove(id: string, trash = false): Promise<{ removed: string }> {
    await box.remove(id)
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
    return (await sandboxOf(id))?.running === true
  },

  // Boat keeps the agent's /opt/data inside its box, so the server's folder never sees what the agent wrote: read through the box.
  async readInside({ id, path, limit }: { id: string; path: string; limit: number }): Promise<Buffer | null> {
    const script = 'f=$1; [ -f "$f" ] && [ ! -L "$f" ] || exit 3; [ "$(stat -c %s "$f")" -le "$2" ] || exit 4; base64 -w0 "$f"'
    const { code, stdout } = await box.run({ spec: guestSpec(id, 'sh'), command: ['-c', script, 'sh', `${GUEST}/${path}`, String(limit)] })
    if (code === 3) return null
    if (code === 4) throw new Error(`that file is over ${limit >> 20} MB`)
    if (code !== 0) throw new Error(`couldn't read ${path} (exit ${code})`)
    return Buffer.from(stdout, 'base64')
  },

  async statInside({ id, paths }: { id: string; paths: string[] }): Promise<{ path: string; size: number }[]> {
    if (!paths.length) return []
    const script = 'for f; do [ -f "$f" ] && [ ! -L "$f" ] && printf "%s %s\\n" "$(stat -c %s "$f")" "$f"; done; true'
    const { stdout } = await box.run({ spec: guestSpec(id, 'sh'), command: ['-c', script, 'sh', ...paths.map((path) => `${GUEST}/${path}`)] })
    return stdout.split('\n').flatMap((line) => {
      const at = line.indexOf(' ')
      const size = Number(line.slice(0, at))
      return at > 0 && Number.isFinite(size) ? [{ path: line.slice(at + 1 + GUEST.length + 1), size }] : []
    })
  },

  async skillsInside(id: string): Promise<{ heads: { file: string; head: string }[]; manifest: string }> {
    const script = 'cd "$1" 2>/dev/null || exit 0; find . -mindepth 2 -maxdepth 4 -type f -name SKILL.md | sort | head -n 900 | while IFS= read -r f; do printf "%s %s\\n" "${f#./}" "$(head -c 4096 "$f" | base64 -w0)"; done; [ -f .bundled_manifest ] && [ ! -L .bundled_manifest ] && printf "M %s\\n" "$(head -c 64000 .bundled_manifest | base64 -w0)"; true'
    const { code, stdout } = await box.run({ spec: guestSpec(id, 'sh'), command: ['-c', script, 'sh', `${GUEST}/skills`] })
    if (code !== 0) throw new Error(`couldn't list skills (exit ${code})`)
    let manifest = ''
    const heads = stdout.split('\n').flatMap((line) => {
      const at = line.lastIndexOf(' ')
      if (at <= 0) return []
      const body = Buffer.from(line.slice(at + 1), 'base64').toString('utf8')
      if (line.slice(0, at) === 'M') { manifest = body; return [] }
      return [{ file: line.slice(0, at), head: body }]
    })
    return { heads, manifest }
  },

  async writeInside({ id, guest, body }: { id: string; guest: string; body: Buffer }): Promise<void> {
    const script = 'set -e; mkdir -p "$(dirname "$1")"; printf %s "$2" | base64 -d > "$1.part"; mv -f "$1.part" "$1"'
    const { code } = await box.run({ spec: guestSpec(id, 'sh'), command: ['-c', script, 'sh', `${GUEST}/${guest}`, body.toString('base64')] })
    if (code !== 0) throw new Error(`couldn't save ${guest} (exit ${code})`)
  },

  async removeInside({ id, guest }: { id: string; guest: string }): Promise<void> {
    const spec = guestSpec(id, 'rm')
    const { code } = await box.run({ spec, command: ['-rf', '--', `${GUEST}/${guest}`] })
    if (code !== 0) throw new Error(`couldn't delete ${guest} (rm exited with ${code})`)
  },
}

function guestSpec(id: string, entrypoint: string): SandboxSpec {
  return { ...scratchSpec({ id, mounts: [{ host: home(id), guest: GUEST, readOnly: false }], tmpfs: [] }), entrypoint, command: [] }
}

async function stop(id: string) {
  await box.set(id, 'stopped')
}

async function start(id: string) {
  const made = await sandboxOf(id)
  if (made?.running) return
  if (made) boxOf(made).beforeStart(id)
  await box.set(id, 'running')
}

function boxOf(made: SandboxState) {
  return harnesses[made.labels['openhut.harness'] as Harness] ?? hermesBox
}

async function list() {
  return (await box.list()).filter((each) => ID.test(each.id))
}

async function sandboxOf(id: string) {
  return (await list()).find((each) => each.id === id)
}

function stateText({ running, paused, startedAt }: SandboxState) {
  if (paused) return 'paused'
  if (running) return 'running'
  return startedAt ? 'exited' : 'created'
}

function outdated({ made, want }: { made: SandboxState; want: SandboxSpec }) {
  return Object.entries(want.labels).some(([name, value]) => made.labels[name] !== value)
}

function stale(made: SandboxState) {
  const started = made.startedAt ? Date.parse(made.startedAt.replace(/(\.\d{3})\d+/, '$1')) : 0
  return Math.max(0, ...boxOf(made).restartFiles.map((name) => Math.floor(statSync(`${conf(made.id)}/${name}`, { throwIfNoEntry: false })?.mtimeMs ?? 0))) > started
}

function specOf({ id, net, browser: on, harness }: { id: string; net: number; browser: boolean; harness: Harness }): SandboxSpec {
  const agent = harnesses[harness].spec(id)
  return {
    ...agent, id, image: config.image, cpus: AGENT_BOX.cpus, memoryMib: on ? browser.memoryMib : AGENT_BOX.memoryMib, user: AGENT_USER,
    mounts: [{ host: RESOLV, guest: '/etc/resolv.conf', readOnly: true }, ...agent.mounts, ...(on ? browser.mounts(id) : [])],
    tmpfs: [{ guest: '/tmp', sizeMib: on ? browser.tmpMib : TMP_MIB }, ...agent.tmpfs],
    labels: { ...agent.labels, 'openhut.browser': on ? 'on' : 'off' },
    net,
  }
}

export type Change = 'created' | 'started' | 'restarted' | 'stopped' | 'paused' | 'pending' | 'none'
type Desired = { id: string; harness: Harness; net: number; files: AgentFiles | ClaudeCodeFiles | CodexFiles; browser: boolean; running: boolean; force: boolean; restart: boolean }
export type Harness = keyof typeof harnesses
