import { existsSync, mkdirSync } from 'node:fs'
import { installed } from '../config.ts'
import { BOT_UID, conf, GUEST, home, own, writeIfChanged } from '../host.ts'
import type { ComputerSpec } from '../computers/computer.ts'
import { isRecord } from '../util.ts'

export const FILES = ['box.json', 'env.sh'] as const
export const OPTIONAL_FILES = ['vault-ca.pem'] as const
export const ENV_GUEST = '/opt/openhut/env.sh'
export const CA_GUEST = '/opt/openhut/vault-ca.pem'
const BOX_GUEST = '/opt/openhut/box.json'
const HEALTH_HOST = installed('box-health.mjs')
const HEALTH_GUEST = '/opt/openhut/box-health.mjs'
const VERSION = 'agent-3'
const MAX_FILE = 512_000

export type BoxFiles = Record<(typeof FILES)[number], string> & Partial<Record<(typeof OPTIONAL_FILES)[number], string>>

export const botComputer = {
  validateFiles(value: unknown): BoxFiles {
    if (!isRecord(value)) throw new Error('missing files')
    const out: Partial<BoxFiles> = {}
    for (const name of FILES) {
      const body = value[name]
      if (typeof body !== 'string' || body.length > MAX_FILE) throw new Error(`missing or oversized ${name}`)
      out[name] = body
    }
    for (const name of OPTIONAL_FILES) {
      const body = value[name]
      if (body === undefined) continue
      if (typeof body !== 'string' || body.length > MAX_FILE) throw new Error(`oversized ${name}`)
      out[name] = body
    }
    return out as BoxFiles
  },

  writeConf(id: string, given: BoxFiles): void {
    const dir = conf(id)
    mkdirSync(dir, { recursive: true })
    own({ path: dir, uid: 0, gid: BOT_UID, mode: 0o750 })
    for (const name of FILES) writeIfChanged(`${dir}/${name}`, given[name])
    for (const name of OPTIONAL_FILES) if (given[name] !== undefined) writeIfChanged(`${dir}/${name}`, given[name])
  },

  makeHome(id: string): void {
    for (const sub of ['', '/home', '/skills']) {
      const dir = `${home(id)}${sub}`
      mkdirSync(dir, { recursive: true })
      own({ path: dir, uid: BOT_UID, gid: BOT_UID, mode: 0o700 })
    }
  },

  spec(id: string): Pick<ComputerSpec, 'entrypoint' | 'command' | 'env' | 'mounts' | 'labels'> {
    const caHost = `${conf(id)}/vault-ca.pem`
    return {
      entrypoint: 'node', command: [HEALTH_GUEST, BOX_GUEST], env: { HOME: `${GUEST}/home`, USER: 'agent' },
      mounts: [
        { host: home(id), guest: GUEST, readOnly: false },
        { host: `${conf(id)}/box.json`, guest: BOX_GUEST, readOnly: true },
        { host: `${conf(id)}/env.sh`, guest: ENV_GUEST, readOnly: true },
        ...(existsSync(caHost) ? [{ host: caHost, guest: CA_GUEST, readOnly: true }] : []),
        { host: HEALTH_HOST, guest: HEALTH_GUEST, readOnly: true },
      ],
      labels: { 'openhut.spec': VERSION },
    }
  },
}
