import { db } from './db.ts'
import { unseal } from './secrets.ts'

export const PROXY_HEADER = 'x-openhut-proxy'
export const RECEIVED_HEADER = 'x-openhut-received-at'

export type Target = { url: string; secret: string; token: string | null }

export type Install = {
  health(target: Target): Promise<{ ok: boolean; version: string | null }>
  idle(target: Target): Promise<{ idle: boolean; nextRoutineAt: string | null }>
  bootstrap(target: Target, body: { bootstrap: string; adminToken: string; openrouterKey: string; openrouterLabel: string }): Promise<void>
  secrets(target: Target, body: { adminToken?: string; openrouterKey?: string; githubApp?: Record<string, unknown>; googleClient?: { id: string; secret: string } }): Promise<void>
  flush(target: Target): Promise<void>
  update(target: Target, body: { version: string }): Promise<{ status: string }>
}

export class InstallError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function call<T>(target: Target, method: string, path: string, body?: unknown, timeout = 10_000): Promise<T> {
  const reply = await fetch(`${target.url}${path}`, {
    method, signal: AbortSignal.timeout(timeout),
    headers: { [PROXY_HEADER]: target.secret, ...target.token && { authorization: `Bearer ${target.token}` }, ...body !== undefined && { 'content-type': 'application/json' } },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!reply.ok) throw new InstallError(reply.status, `The install answered ${reply.status} to ${method} ${path}.`)
  return reply.json().catch(() => ({})) as Promise<T>
}

export const install: Install = {
  async health(target) {
    try {
      const answer = await call<{ build?: string }>(target, 'GET', '/api/health', undefined, 5_000)
      return { ok: true, version: answer.build ?? null }
    } catch {
      return { ok: false, version: null }
    }
  },
  idle: (target) => call(target, 'GET', '/api/idle'),
  bootstrap: async (target, body) => { await call(target, 'POST', '/api/cloud/bootstrap', body) },
  secrets: async (target, body) => { await call(target, 'PUT', '/api/cloud/secrets', body) },
  flush: async (target) => { await call(target, 'POST', '/api/cloud/flush', {}, 60_000) },
  update: (target, body) => call(target, 'POST', '/api/cloud/update', body),
}

export async function targetOf(org: string): Promise<Target | null> {
  const row = await db.selectFrom('machine').innerJoin('org', 'org.id', 'machine.org_id')
    .select(['machine.url', 'machine.secret_sealed', 'org.admin_token_sealed']).where('machine.org_id', '=', org).executeTakeFirst()
  if (!row?.url) return null
  return { url: row.url, secret: unseal(row.secret_sealed), token: row.admin_token_sealed ? unseal(row.admin_token_sealed) : null }
}
