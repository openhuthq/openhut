import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { config } from '../../agentd/config.ts'
import { CLAUDE, conf, home } from '../../agentd/host.ts'
import { acpBox, GUEST } from '../acp-box.ts'

export const FILES = ['settings.json', 'CLAUDE.md'] as const
const ACP_HOST = join(config.bin, 'claude-agent-acp')
const ACP_GUEST = '/opt/claude-agent-acp'
const SKILLS = `${config.assets}/vendor/hermes-skills`
const MOUNTS = createHash('sha256').update(`${ACP_HOST}\n${SKILLS}\n${CLAUDE}`).digest('hex').slice(0, 16)

export const claudeCodeBox = acpBox({
  harness: 'claude-code',
  version: `claude-code-2-${MOUNTS}`,
  files: FILES,
  homeDirs: ['/.claude', '/home', '/memories', '/skills'],
  settings: `${GUEST}/.claude/settings.json`,
  command: ['node', `${ACP_GUEST}/node_modules/@agentclientprotocol/claude-agent-acp/dist/index.js`],
  env: {
    HOME: `${GUEST}/home`,
    USER: 'agent',
    CLAUDE_CONFIG_DIR: `${GUEST}/.claude`,
    CLAUDE_CODE_EXECUTABLE: '/usr/local/bin/claude',
    DISABLE_AUTOUPDATER: '1',
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    ENABLE_TOOL_SEARCH: 'false',
  },
  mounts: (id) => [
    { host: `${home(id)}/skills`, guest: `${GUEST}/.claude/skills`, readOnly: false },
    { host: `${conf(id)}/settings.json`, guest: `${GUEST}/.claude/settings.json`, readOnly: true },
    { host: `${conf(id)}/CLAUDE.md`, guest: `${GUEST}/.claude/CLAUDE.md`, readOnly: true },
    { host: SKILLS, guest: `${GUEST}/home/.claude/skills`, readOnly: true },
    { host: CLAUDE, guest: '/usr/local/bin/claude', readOnly: true },
    { host: ACP_HOST, guest: ACP_GUEST, readOnly: true },
  ],
})

export type ClaudeCodeFiles = Record<(typeof FILES)[number], string>
