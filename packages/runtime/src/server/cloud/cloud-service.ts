import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { sql } from 'kysely'
import * as z from 'zod/mini'
import { adminService } from '../admin/admin-service.ts'
import { providerService } from '../models/provider-service.ts'
import { config } from '../platform/config.ts'
import { db, pglite } from '../platform/db.ts'
import { emit, listen, log } from '../platform/events.ts'
import { HttpError, messageOf } from '../platform/http-error.ts'
import { sameSecret, sha } from '../platform/secrets.ts'
import { settings, type GithubApp, type GoogleClient } from '../platform/settings.ts'
import { broker } from '../../plugins/broker/broker.ts'
import { adminToken } from '../admin/admin-token.ts'

const run = promisify(execFile)
const TIMEOUT_MS = 10_000
const REFUSED = new Set([401, 402, 403])
const Refused = z.object({ retry: z.boolean(), balance: z.number() })
const KeyUsage = z.object({ data: z.object({ usage: z.number() }) })
const CLOUD = { id: 'cloud' }

let bootstrapping = false
let spent: number | undefined

export const cloudService = {
  async bootstrap({ bootstrap, adminToken: token, openrouterKey, openrouterLabel }: { bootstrap: string; adminToken: string; openrouterKey: string; openrouterLabel: string }): Promise<void> {
    const expected = config.cloudBootstrapSha256
    if (!expected || settings.cloudBootstrapped() || bootstrapping || !sameSecret({ given: sha(bootstrap), expected: expected.toLowerCase() })) throw new HttpError(403, 'This install doesn\'t take a bootstrap.')
    bootstrapping = true
    try {
      await providerService.setKey({ id: 'openrouter', key: openrouterKey, label: openrouterLabel })
      await settings.setAdminToken(token)
      await settings.setCloudBootstrapped()
    } finally {
      bootstrapping = false
    }
    emit({ name: 'cloud.bootstrapped', actor: CLOUD })
  },

  async secrets({ adminToken: token, openrouterKey, githubApp, googleClient }: { adminToken?: string; openrouterKey?: string; githubApp?: GithubApp; googleClient?: GoogleClient }): Promise<void> {
    if (openrouterKey) await providerService.setKey({ id: 'openrouter', key: openrouterKey })
    if (token) await settings.setAdminToken(token)
    await broker.configure({ githubApp, googleClient })
    emit({ name: 'cloud.secrets_rotated', actor: CLOUD, properties: { adminToken: !!token, openrouterKey: !!openrouterKey, githubApp: !!githubApp, googleClient: !!googleClient } })
  },

  async flush(): Promise<void> {
    await sql`checkpoint`.execute(db)
    await pglite.syncToFs()
    await run('sync')
  },

  async update({ version }: { version: string }): Promise<{ object: 'update'; status: string; to: string }> {
    if (version === config.build) return { object: 'update', status: 'current', to: version }
    const started = await adminService.startUpdate({ actor: CLOUD, wanted: version })
    return { object: 'update', status: started.status, to: started.to }
  },

  async exported(): Promise<Blob> {
    await cloudService.flush().catch(() => undefined)
    return pglite.dumpDataDir('gzip')
  },

  async turnEnded({ agent }: { agent: { id: string; name: string } }): Promise<void> {
    const usd = await spentSince()
    await call({ path: '/api/installs/turns', body: { agent, ...usd !== undefined && { usd } } })
  },

  async refused(): Promise<{ retry: boolean; balance: number }> {
    const answer = Refused.parse(await call({ path: '/api/installs/refused' }))
    if (!answer.retry) emit({ name: 'credits.out', actor: CLOUD, target: { type: 'credits', id: 'openrouter' }, properties: { balance: answer.balance } })
    return answer
  },

  start(): void {
    if (config.cloudUrl) void spentSince()
    listen(({ name, target }) => {
      if (name === 'agent.turn_ended' && config.cloudUrl && target && typeof target.name === 'string') void cloudService.turnEnded({ agent: { id: target.id, name: target.name } }).catch((err: unknown) => log.warn({ event: 'cloud.turn_report_failed', error: messageOf(err) }))
    })
  },

  observe({ provider, status }: { provider: string; status: number }): void {
    if (!config.cloudUrl || provider !== 'openrouter' || !REFUSED.has(status) || !providerService.credits('openrouter')) return
    void cloudService.refused().catch((err: unknown) => log.warn({ event: 'cloud.refused_report_failed', error: messageOf(err) }))
  },
}

async function call({ path, body }: { path: string; body?: unknown }): Promise<unknown> {
  const token = adminToken.current()
  if (!config.cloudUrl || !token) throw new HttpError(409, 'This install has no control plane to report to.')
  const res = await fetch(`${config.cloudUrl}${path}`, {
    method: 'POST', signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { authorization: `Bearer ${token}`, ...body !== undefined && { 'content-type': 'application/json' } },
    ...body !== undefined && { body: JSON.stringify(body) },
  })
  if (!res.ok) throw new Error(`the control plane answered ${res.status}`)
  return res.status === 204 ? undefined : res.json().catch(() => undefined)
}

async function spentSince(): Promise<number | undefined> {
  const key = providerService.credits('openrouter') ? settings.providerKey('openrouter') : ''
  if (!key) return undefined
  const res = await fetch(`${config.openrouterApi}/v1/key`, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(TIMEOUT_MS) }).catch(() => undefined)
  const usage = z.safeParse(KeyUsage, await res?.json().catch(() => undefined)).data?.data.usage
  if (usage === undefined) return undefined
  const before = spent
  spent = usage
  return before === undefined ? undefined : Math.max(0, usage - before)
}
