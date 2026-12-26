import { createHash, randomUUID } from 'node:crypto'
import { sql } from 'kysely'
import { telemetryEvent, telemetryLabel, telemetryOwnerDomain, telemetryTeamName, TELEMETRY_MAX_BATCH, type TelemetryName } from '@openhut/common/telemetry.ts'
import { config } from './config.ts'
import { db } from './db.ts'
import { log } from './events.ts'
import { messageOf } from './http-error.ts'
import { orgScope } from './org-scope.ts'
import { settings } from './settings.ts'

const TIMEOUT_MS = 20_000
const REFUSED = new Set([400, 413])
const sending = new Map<string, Promise<void>>()

export const track = {
  on: (): boolean => !!config.cloud || settings.sharing(),

  async identify({ startup = false } = {}): Promise<void> {
    if (config.cloud || !settings.sharing()) return
    // Keep labels out of the queue. The sender reads current permissions even on retries.
    const { agents } = await db.selectFrom('agent').select(sql<number>`count(*)::int`.as('agents')).executeTakeFirstOrThrow()
    const key = startup ? `identify:${await settings.installId()}:${config.build}` : undefined
    await track.event({ name: 'server_identified', key, properties: { agents } })
  },

  async event({ name, properties, key }: { name: TelemetryName; properties?: Record<string, unknown>; key?: string }): Promise<void> {
    if (!track.on()) return
    const event = telemetryEvent({ id: key ? idOf(`${orgScope.current()}:${key}`) : randomUUID(), name, properties })
    if (!event?.id) return
    const saved = await db.insertInto('event').values({ id: event.id, name, properties: JSON.stringify(event.properties), created_at: new Date(event.at) })
      .onConflict((oc) => oc.column('id').doNothing()).returning('id').executeTakeFirst()
    // An update may have queued an identification just before a failed send.
    if (saved || name === 'server_identified') void track.flush()
  },

  flush(): Promise<void> {
    const org = orgScope.current()
    const next = (sending.get(org) ?? Promise.resolve()).then(send).catch((err: unknown) => log.warn({ event: 'track.send_failed', org, error: messageOf(err) }))
    sending.set(org, next)
    void next.then(() => { if (sending.get(org) === next) sending.delete(org) })
    return next
  },

  async forget(): Promise<void> {
    await db.deleteFrom('event').where('sent_at', 'is', null).execute()
  },
}

async function send(): Promise<void> {
  while (config.eventsUrl && track.on()) {
    const rows = await db.selectFrom('event').select(['id', 'name', 'properties', 'created_at']).where('sent_at', 'is', null).orderBy('created_at').limit(TELEMETRY_MAX_BATCH).execute()
    if (!rows.length) return
    const instance = await settings.installId()
    const domain = !config.cloud && !telemetryTeamName(settings.teamName()) ? await workDomain() : undefined
    const teamName = config.cloud ? undefined : telemetryTeamName(settings.teamName())
    const label = config.cloud
      ? telemetryLabel('cloud', settings.teamName() ?? (await db.selectFrom('org').select('name').where('id', '=', orgScope.current()).executeTakeFirst())?.name)
      : settings.sharedHostname()
    if (!track.on()) return
    const res = await fetch(config.eventsUrl, {
      method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS),
      body: JSON.stringify({
        instance, label, teamName, ownerDomain: teamName ? undefined : domain, version: config.build, kind: config.cloud ? 'cloud' : 'server', ...config.cloud && { country: settings.country() },
        events: rows.map(({ id, name, properties, created_at }) => ({ id, name, properties, at: new Date(created_at).getTime() })),
      }),
    })
    if (!res.ok && !REFUSED.has(res.status)) throw new Error(`openhut.dev answered ${res.status}`)
    if (!res.ok) log.warn({ event: 'track.refused', status: res.status, events: rows.length })
    await db.updateTable('event').set({ sent_at: new Date() }).where('id', 'in', rows.map((row) => row.id)).execute()
  }
}

async function workDomain(): Promise<string | undefined> {
  const owner = await db.selectFrom('member as m').innerJoin('account as a', 'a.id', 'm.account_id')
    .select(sql<string>`split_part(a.email, '@', 2)`.as('domain'))
    .where('m.role', '=', 'owner').where('m.removed_at', 'is', null).executeTakeFirst()
  return telemetryOwnerDomain(owner?.domain)
}

function idOf(key: string): string {
  return createHash('sha256').update(key).digest('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12}).*$/, '$1-$2-$3-$4-$5')
}
