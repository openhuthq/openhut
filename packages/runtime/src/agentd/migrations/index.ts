import { createHash } from 'node:crypto'
import type { Sandboxes, SandboxSpec } from '../sandbox/sandbox.ts'
import { acpAdapters } from './0001-acp-adapters.ts'

export type Migration = { id: string; description: string; sandboxes: Sandboxes['name'][]; needed: (spec: SandboxSpec) => boolean; script: string[] }

const MIGRATIONS: Migration[] = [acpAdapters]

export function migrationsFor(sandbox: Sandboxes['name']) {
  const list = MIGRATIONS.filter((each) => each.sandboxes.includes(sandbox))
  return { list, id: createHash('sha256').update(list.map(keyOf).join(' ')).digest('hex').slice(0, 12) }
}

export function migrate({ migrations, root, markers }: { migrations: Migration[]; root: string; markers: string }): string[] {
  if (!migrations.length) return []
  return [
    `sh -se <<'OPENHUT_MIGRATIONS' || exit 1`,
    'set -e',
    `mkdir -p ${markers}`,
    `exec 9>${markers}/.lock; flock 9`,
    ...migrations.flatMap((each) => [
      `if [ ! -f ${markers}/${keyOf(each)} ]; then`,
      `echo "openhut migration ${each.id}: ${each.description}"`,
      `sh -se <<'OPENHUT_MIGRATION'`,
      `set -e; ROOT=${root}`,
      ...each.script,
      'OPENHUT_MIGRATION',
      `touch ${markers}/${keyOf(each)}`,
      'fi',
    ]),
    'OPENHUT_MIGRATIONS',
  ]
}

function keyOf(migration: Migration) {
  return `${migration.id}-${createHash('sha256').update(migration.script.join('\n')).digest('hex').slice(0, 12)}`
}
