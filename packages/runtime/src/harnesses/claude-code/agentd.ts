import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { config } from '../../agentd/config.ts'
import { AGENT_UID, CLAUDE, conf, home, own, writeIfChanged } from '../../agentd/host.ts'
import type { SandboxSpec } from '../../agentd/sandbox/sandbox.ts'
import { isRecord } from '../../agentd/util.ts'

export const FILES = ['settings.json', 'CLAUDE.md'] as const
const GUEST = '/opt/data'
const ACP_HOST = join(config.bin, 'claude-agent-acp')
const ACP_GUEST = '/opt/claude-agent-acp'
const SKILLS = `${config.assets}/vendor/hermes-skills`
const MOUNTS = createHash('sha256').update(`${ACP_HOST}\n${SKILLS}\n${CLAUDE}`).digest('hex').slice(0, 16)
const SPEC = 'claude-code-1'
const HOME_DIRS = ['', '/.claude', '/home', '/memories', '/skills']
const SESSIONS = 'acp-sessions.json'
const MAX_SESSIONS = 1000
const MAX_FILE = 200_000
const ENV = {
  HOME: `${GUEST}/home`,
  USER: 'agent',
  CLAUDE_CONFIG_DIR: `${GUEST}/.claude`,
  CLAUDE_CODE_EXECUTABLE: '/usr/local/bin/claude',
  DISABLE_AUTOUPDATER: '1',
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  ENABLE_TOOL_SEARCH: 'false',
}

export const ACP_COMMAND = ['node', `${ACP_GUEST}/node_modules/@agentclientprotocol/claude-agent-acp/dist/index.js`]

export const claudeCodeBox = {
  validateFiles(value: unknown): ClaudeCodeFiles {
    if (!isRecord(value)) throw new Error('missing files')
    const files: Partial<ClaudeCodeFiles> = {}
    for (const name of FILES) {
      const body = value[name]
      if (typeof body !== 'string' || body.length > MAX_FILE) throw new Error(`missing or oversized ${name}`)
      files[name] = body
    }
    return files as ClaudeCodeFiles
  },

  writeConf(id: string, files: ClaudeCodeFiles): { promptsChanged: boolean } {
    const dir = conf(id)
    mkdirSync(dir, { recursive: true })
    own({ path: dir, uid: 0, gid: AGENT_UID, mode: 0o750 })
    for (const name of FILES) writeIfChanged(`${dir}/${name}`, files[name])
    return { promptsChanged: false }
  },

  refreshPrompts: async () => {},

  makeHome(id: string): void {
    for (const sub of HOME_DIRS) {
      const dir = `${home(id)}${sub}`
      mkdirSync(dir, { recursive: true })
      own({ path: dir, uid: AGENT_UID, gid: AGENT_UID, mode: 0o700 })
    }
  },

  spec(id: string): Pick<SandboxSpec, 'entrypoint' | 'command' | 'env' | 'mounts' | 'tmpfs' | 'labels'> {
    return {
      entrypoint: 'sleep', command: ['infinity'], env: ENV,
      mounts: [
        { host: home(id), guest: GUEST, readOnly: false },
        { host: `${home(id)}/skills`, guest: `${GUEST}/.claude/skills`, readOnly: false },
        { host: `${conf(id)}/settings.json`, guest: `${GUEST}/.claude/settings.json`, readOnly: true },
        { host: `${conf(id)}/CLAUDE.md`, guest: `${GUEST}/.claude/CLAUDE.md`, readOnly: true },
        { host: SKILLS, guest: `${GUEST}/home/.claude/skills`, readOnly: true },
        { host: CLAUDE, guest: '/usr/local/bin/claude', readOnly: true },
        { host: ACP_HOST, guest: ACP_GUEST, readOnly: true },
      ],
      tmpfs: [],
      labels: { 'openhut.spec': SPEC, 'openhut.harness': 'claude-code', 'openhut.mounts': MOUNTS },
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

export type ClaudeCodeFiles = Record<(typeof FILES)[number], string>
