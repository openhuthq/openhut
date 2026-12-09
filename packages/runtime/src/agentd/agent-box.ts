import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { AGENT_UID, conf, home, own, writeIfChanged } from './host.ts'
import type { SandboxSpec } from './sandbox/sandbox.ts'
import { isRecord } from './util.ts'

export const GUEST = '/opt/data'
export const FILES = ['box.json', 'env.sh'] as const
export const ENV_GUEST = '/opt/openhut/env.sh'
const BOX_GUEST = '/opt/openhut/box.json'
const HEALTH_HOST = fileURLToPath(new URL('../../../../install/box-health.mjs', import.meta.url))
const HEALTH_GUEST = '/opt/openhut/box-health.mjs'
const VERSION = 'agent-1'
const MAX_FILE = 200_000

export type BoxFiles = Record<(typeof FILES)[number], string>

export const agentBox = {
  validateFiles(value: unknown): BoxFiles {
    if (!isRecord(value)) throw new Error('missing files')
    const out: Partial<BoxFiles> = {}
    for (const name of FILES) {
      const body = value[name]
      if (typeof body !== 'string' || body.length > MAX_FILE) throw new Error(`missing or oversized ${name}`)
      out[name] = body
    }
    return out as BoxFiles
  },

  writeConf(id: string, given: BoxFiles): void {
    const dir = conf(id)
    mkdirSync(dir, { recursive: true })
    own({ path: dir, uid: 0, gid: AGENT_UID, mode: 0o750 })
    for (const name of FILES) writeIfChanged(`${dir}/${name}`, given[name])
  },

  makeHome(id: string): void {
    for (const sub of ['', '/home', '/memories', '/skills']) {
      const dir = `${home(id)}${sub}`
      mkdirSync(dir, { recursive: true })
      own({ path: dir, uid: AGENT_UID, gid: AGENT_UID, mode: 0o700 })
    }
  },

  spec(id: string): Pick<SandboxSpec, 'entrypoint' | 'command' | 'env' | 'mounts' | 'tmpfs' | 'labels'> {
    return {
      entrypoint: 'node', command: [HEALTH_GUEST, BOX_GUEST], env: { HOME: `${GUEST}/home`, USER: 'agent' },
      mounts: [
        { host: home(id), guest: GUEST, readOnly: false },
        { host: `${conf(id)}/box.json`, guest: BOX_GUEST, readOnly: true },
        { host: `${conf(id)}/env.sh`, guest: ENV_GUEST, readOnly: true },
        { host: HEALTH_HOST, guest: HEALTH_GUEST, readOnly: true },
      ],
      tmpfs: [],
      labels: { 'openhut.spec': VERSION },
    }
  },
}
