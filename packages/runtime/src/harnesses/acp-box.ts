import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { AGENT_UID, conf, home, own, writeIfChanged } from '../agentd/host.ts'
import type { Mount, SandboxSpec } from '../agentd/sandbox/sandbox.ts'
import { isRecord } from '../agentd/util.ts'

export const GUEST = '/opt/data'
const BRIDGE_HOST = fileURLToPath(new URL('../../../../install/acp-bridge.mjs', import.meta.url))
const BRIDGE_GUEST = '/opt/acp-bridge.mjs'
const WS_HOST = dirname(fileURLToPath(import.meta.resolve('ws/package.json')))
const WS_GUEST = '/opt/node_modules/ws'
const SESSIONS = 'acp-sessions.json'
const MAX_SESSIONS = 1000
const MAX_FILE = 200_000

export function acpBox<F extends string>({ harness, version, files, homeDirs, settings, command, env, mounts }: {
  harness: string
  version: string
  files: readonly F[]
  homeDirs: string[]
  settings: string
  command: string[]
  env: Record<string, string>
  mounts: (id: string) => Mount[]
}) {
  return {
    validateFiles(value: unknown): Record<F, string> {
      if (!isRecord(value)) throw new Error('missing files')
      const out: Partial<Record<F, string>> = {}
      for (const name of files) {
        const body = value[name]
        if (typeof body !== 'string' || body.length > MAX_FILE) throw new Error(`missing or oversized ${name}`)
        out[name] = body
      }
      return out as Record<F, string>
    },

    writeConf(id: string, given: Record<F, string>): { promptsChanged: boolean } {
      const dir = conf(id)
      mkdirSync(dir, { recursive: true })
      own({ path: dir, uid: 0, gid: AGENT_UID, mode: 0o750 })
      for (const name of files) writeIfChanged(`${dir}/${name}`, given[name])
      return { promptsChanged: false }
    },

    refreshPrompts: async () => {},

    makeHome(id: string): void {
      for (const sub of ['', ...homeDirs]) {
        const dir = `${home(id)}${sub}`
        mkdirSync(dir, { recursive: true })
        own({ path: dir, uid: AGENT_UID, gid: AGENT_UID, mode: 0o700 })
      }
    },

    spec(id: string): Pick<SandboxSpec, 'entrypoint' | 'command' | 'env' | 'mounts' | 'tmpfs' | 'labels'> {
      return {
        entrypoint: 'node', command: [BRIDGE_GUEST, settings, ...command], env,
        mounts: [{ host: home(id), guest: GUEST, readOnly: false }, ...mounts(id), { host: BRIDGE_HOST, guest: BRIDGE_GUEST, readOnly: true }, { host: WS_HOST, guest: WS_GUEST, readOnly: true }],
        tmpfs: [],
        labels: { 'openhut.spec': version, 'openhut.harness': harness },
      }
    },

    beforeStart: () => {},
    restartFiles: [] as string[],

    session({ id, key, set }: { id: string; key: string; set?: string }): string | null {
      const file = `${conf(id)}/${SESSIONS}`
      const known: Record<string, string> = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
      if (!set) return known[key] ?? null
      mkdirSync(conf(id), { recursive: true })
      const kept = Object.entries(known).filter(([name]) => name !== key).slice(1 - MAX_SESSIONS)
      writeIfChanged(file, `${JSON.stringify(Object.fromEntries([...kept, [key, set]]))}\n`)
      return set
    },
  }
}
