import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { config } from '../../agentd/config.ts'
import { conf, home } from '../../agentd/host.ts'
import { acpBox, GUEST } from '../acp-box.ts'

export const FILES = ['openhut.json', 'config.toml', 'AGENTS.md'] as const
const ACP_HOST = join(config.bin, 'codex-acp')
const ACP_GUEST = '/opt/codex-acp'
const SKILLS = `${config.assets}/vendor/hermes-skills`
const MOUNTS = createHash('sha256').update(`${ACP_HOST}\n${SKILLS}`).digest('hex').slice(0, 16)

export const codexBox = acpBox({
  harness: 'codex',
  version: `codex-1-${MOUNTS}`,
  files: FILES,
  homeDirs: ['/.codex', '/home', '/memories', '/skills'],
  settings: `${GUEST}/.codex/openhut.json`,
  command: [`${ACP_GUEST}/codex-acp`],
  env: { HOME: `${GUEST}/home`, USER: 'agent', CODEX_HOME: `${GUEST}/.codex` },
  mounts: (id) => [
    { host: `${home(id)}/skills`, guest: `${GUEST}/.codex/skills`, readOnly: false },
    { host: `${conf(id)}/openhut.json`, guest: `${GUEST}/.codex/openhut.json`, readOnly: true },
    { host: `${conf(id)}/config.toml`, guest: `${GUEST}/.codex/config.toml`, readOnly: true },
    { host: `${conf(id)}/AGENTS.md`, guest: `${GUEST}/.codex/AGENTS.md`, readOnly: true },
    { host: SKILLS, guest: `${GUEST}/home/.agents/skills`, readOnly: true },
    { host: ACP_HOST, guest: ACP_GUEST, readOnly: true },
  ],
})

export type CodexFiles = Record<(typeof FILES)[number], string>
