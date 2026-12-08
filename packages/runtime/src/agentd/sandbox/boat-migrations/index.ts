import { createHash } from 'node:crypto'
import type { SandboxSpec } from '../sandbox.ts'
import { acpAdapters } from './0001-acp-adapters.ts'

// Changes to boxes that already exist. Add a numbered file here when a box needs something its snapshot didn't have.
// The bake runs them all, so new boxes start current. agentd runs them on every box at startup, in the background,
// and a launch runs the ones its harness needs before the harness starts. Each one runs once per box: its marker
// is keyed by a hash of its script, so editing a script runs it again. Scripts run as root on the box, under `set -e`,
// with $ROOT set to the agent's root filesystem.
export type Migration = { id: string; description: string; needed: (spec: SandboxSpec) => boolean; script: string[] }

export const ROOT = '/opt/agent'
export const MIGRATIONS: Migration[] = [acpAdapters]
export const MIGRATIONS_ID = createHash('sha256').update(MIGRATIONS.map(keyOf).join(' ')).digest('hex').slice(0, 12)

const MARKERS = `${ROOT}/opt/openhut-migrations`

// One shell command that runs the given migrations a box hasn't run yet, one box-wide lock at a time.
export function migrate(migrations: Migration[]): string[] {
  if (!migrations.length) return []
  return [
    `sh -se <<'OPENHUT_MIGRATIONS' || exit 1`,
    'set -e',
    `mkdir -p ${MARKERS}`,
    'exec 9>/run/openhut-migrations.lock; flock 9',
    ...migrations.flatMap((each) => [
      `if [ ! -f ${MARKERS}/${keyOf(each)} ]; then`,
      `echo "openhut migration ${each.id}: ${each.description}"`,
      `sh -se <<'OPENHUT_MIGRATION'`,
      `set -e; ROOT=${ROOT}`,
      ...each.script,
      'OPENHUT_MIGRATION',
      `touch ${MARKERS}/${keyOf(each)}`,
      'fi',
    ]),
    'OPENHUT_MIGRATIONS',
  ]
}

function keyOf(migration: Migration) {
  return `${migration.id}-${createHash('sha256').update(migration.script.join('\n')).digest('hex').slice(0, 12)}`
}
