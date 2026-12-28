import { sha } from '../../server/platform/secrets.ts'
import { z } from 'zod'
import { HttpError } from '../../server/platform/http-error.ts'
import { redactValues } from '../connections/redact.ts'
import type { cloudflare } from './cloudflare.ts'

const LIMIT = 65536
const date = z.iso.datetime({ offset: true })
const changed = () => new HttpError(409, 'The private copy changed. Check app_snapshot_info again before replacing it.')
const denied = () => new HttpError(403, 'You need access to the live app to save a private snapshot.')
type Row = { value: string | null; snapshot_at?: string | null }
type Store = { query: ReturnType<typeof cloudflare>['query']; database: string; release: string; email: string }
export type Replacement = { expected: string; load: () => Promise<{ asOf: string; data: unknown }> }

function info({ value, snapshot_at }: Row) {
  const revision = value === null ? 'empty' : sha((snapshot_at ?? '') + '\n' + value)
  return { revision, bytes: Buffer.byteLength(value ?? ''), maxBytes: LIMIT, lastImportedAsOf: snapshot_at ?? undefined }
}

export function sourceSnapshot(text: string) {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new HttpError(400, 'The source needs to return JSON.')
  }
  const envelope = z.object({ asOf: z.string(), data: z.unknown().nonoptional() })
  const rows = z.object({ rows: z.tuple([envelope]), truncated: z.literal(false) }).safeParse(raw)
  const result = envelope.safeParse(rows.success ? rows.data.rows[0] : raw)
  if (!result.success) throw new HttpError(400, 'The source must return one dated snapshot with asOf and data.')
  return result.data
}

// Use the same expiring grant and personal row as the published app. No shared state or caller-supplied email.
const allowed = 'g.release = ?1 AND g.expires > unixepoch() AND EXISTS (SELECT 1 FROM json_each(g.viewers) WHERE value = ?2)'
export async function privateSnapshot({ query, database, release, email }: Store, write?: Replacement) {
  const [current] = await query<Row>(database, `SELECT s.* FROM grants g LEFT JOIN state s ON s.owner = ?2 WHERE ${allowed}`, [release, email])
  if (!current) throw denied()
  const before = info(current)
  if (!write) return before
  if (write.expected !== before.revision) throw changed()
  const { asOf, data } = await write.load()
  if (!date.safeParse(asOf).success || !Number.isFinite(Date.parse(asOf)) || Date.parse(asOf) > Date.now()) {
    throw new HttpError(400, 'Use the source date and time with a time zone. It can’t be in the future.')
  }
  const stamp = new Date(asOf).toISOString()
  if (current.snapshot_at && stamp <= current.snapshot_at) throw new HttpError(409, 'The saved snapshot is already this recent or newer.')
  if (data === null || typeof data !== 'object') throw new HttpError(400, 'Send a JSON object or array for the snapshot.')
  const value = JSON.stringify(data)
  if (Buffer.byteLength(value) > LIMIT) throw new HttpError(413, 'The snapshot exceeds 65,536 bytes. Send a smaller report.')
  if (JSON.stringify(redactValues(data)) !== value) throw new HttpError(400, 'Remove credentials from the snapshot. Keep service keys in Connections.')

  // Old apps can import without a redeploy. The app lease serializes schema changes. A browser can
  // still save while the source runs, so check both the date and the exact previous value in D1.
  if (!Object.hasOwn(current, 'snapshot_at')) await query(database, 'ALTER TABLE state ADD COLUMN snapshot_at TEXT')
  const [saved] = await query(database, `INSERT INTO state (owner, value, snapshot_at)
    SELECT ?2, ?3, ?4 FROM grants g WHERE ${allowed}
      AND coalesce((SELECT value FROM state WHERE owner = ?2), '') = ?5
      AND coalesce((SELECT snapshot_at FROM state WHERE owner = ?2), '') = ?6
    ON CONFLICT(owner) DO UPDATE SET value = excluded.value, snapshot_at = excluded.snapshot_at
    WHERE state.snapshot_at IS NULL OR state.snapshot_at < excluded.snapshot_at RETURNING snapshot_at`,
  [release, email, value, stamp, current.value ?? '', current.snapshot_at ?? ''])
  if (!saved) throw changed()
  return info({ value, snapshot_at: stamp })
}
