import { createHash, createHmac } from 'node:crypto'
import { sql, type Kysely } from 'kysely'
import { config } from './config.ts'
import { db } from './db.ts'
import type { Database } from './db-schema.ts'
import { HttpError } from './http-error.ts'

export type FileStore = {
  put(key: string, body: Buffer): Promise<void>
  get(key: string): Promise<Buffer | null>
  remove(key: string): Promise<void>
}

const KEY = /^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/
function checked(key: string): string {
  if (!KEY.test(key) || key.split('/').some((part) => part === '..' || part === '.')) throw new HttpError(400, `${key} isn't a file name OpenHut can store.`)
  return key
}

export function dbStore(db: Kysely<Database>): FileStore {
  let ready: Promise<unknown> | undefined
  const table = () => (ready ??= sql`create table if not exists file_blob (key text primary key, body bytea not null)`.execute(db).catch((error) => {
    ready = undefined
    throw error
  }))
  return {
    async put(key, body) {
      await table()
      await sql`insert into file_blob (key, body) values (${checked(key)}, decode(${body.toString('base64')}, 'base64')) on conflict (key) do update set body = excluded.body`.execute(db)
    },
    async get(key) {
      await table()
      const row = (await sql<{ body: string }>`select encode(body, 'base64') as body from file_blob where key = ${checked(key)}`.execute(db)).rows[0]
      return row ? Buffer.from(row.body, 'base64') : null
    },
    async remove(key) {
      await table()
      await sql`delete from file_blob where key = ${checked(key)}`.execute(db)
    },
  }
}

export type S3 = { endpoint: string; bucket: string; accessKeyId: string; secretAccessKey: string; region?: string }

const S3_MS = 60_000

export function s3Store(s3: S3): FileStore {
  const send = async (method: string, key: string, body?: Buffer): Promise<Response> => {
    const url = new URL(`${s3.endpoint.replace(/\/$/, '')}/${s3.bucket}/${checked(key).split('/').map(encodeURIComponent).join('/')}`)
    const headers = sign({ s3, method, url, payload: body ?? Buffer.alloc(0), headers: {}, now: new Date() })
    const res = await fetch(url, { method, headers, body: body ? new Uint8Array(body) : undefined, signal: AbortSignal.timeout(S3_MS) })
    if (!res.ok && res.status !== 404) throw new HttpError(502, `The file store answered ${res.status} to ${method} ${key}: ${(await res.text()).slice(0, 200)}`)
    return res
  }
  return {
    async put(key, body) { await send('PUT', key, body) },
    async get(key) {
      const res = await send('GET', key)
      return res.status === 404 ? null : Buffer.from(await res.arrayBuffer())
    },
    async remove(key) { await send('DELETE', key) },
  }
}

export function sign({ s3, method, url, payload, headers, now }: { s3: S3; method: string; url: URL; payload: Buffer; headers: Record<string, string>; now: Date }): Record<string, string> {
  const amzDate = now.toISOString().replace(/[-:]|\.\d{3}/g, '')
  const day = amzDate.slice(0, 8)
  const region = s3.region ?? 'auto'
  const all: Record<string, string> = { ...headers, host: url.host, 'x-amz-content-sha256': hex(payload), 'x-amz-date': amzDate }
  const names = Object.keys(all).map((name) => name.toLowerCase()).sort()
  const lower = Object.fromEntries(Object.entries(all).map(([name, value]) => [name.toLowerCase(), value.trim()]))
  const query = [...url.searchParams].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => `${uri(k)}=${uri(v)}`).join('&')
  const request = [method, url.pathname, query, names.map((name) => `${name}:${lower[name]}\n`).join(''), names.join(';'), lower['x-amz-content-sha256']].join('\n')
  const scope = `${day}/${region}/s3/aws4_request`
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, hex(request)].join('\n')
  const key = [day, region, 's3', 'aws4_request'].reduce<Buffer>((k, part) => hmac(k, part), Buffer.from(`AWS4${s3.secretAccessKey}`))
  const signature = createHmac('sha256', key).update(toSign).digest('hex')
  return { ...all, authorization: `AWS4-HMAC-SHA256 Credential=${s3.accessKeyId}/${scope},SignedHeaders=${names.join(';')},Signature=${signature}` }
}

// Every file people open is kept here: R2 (or any S3) when OPENHUT_FILES_S3 is set, else the database.
export const fileStore: FileStore = config.filesS3 ? s3Store(config.filesS3) : dbStore(db)

const hex = (data: string | Buffer): string => createHash('sha256').update(data).digest('hex')
const hmac = (key: Buffer, data: string): Buffer => createHmac('sha256', key).update(data).digest()
const uri = (s: string): string => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
