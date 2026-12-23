import type { Duplex } from 'node:stream'
import type { Selectable } from 'kysely'
import type { WebSocket } from 'ws'
import type { Computer, ConnectCommand, JoinComputer } from '@openhut/common/computers.ts'
import type { Deleted } from '@openhut/common/api.ts'
import { LINK_REFUSED, PROTOCOL, SETUP } from '@openhut/runtime/contract.ts'
import { config } from '../server/platform/config.ts'
import { db } from '../server/platform/db.ts'
import type { Database } from '../server/platform/db-schema.ts'
import { emit, log } from '../server/platform/events.ts'
import { HttpError, messageOf } from '../server/platform/http-error.ts'
import { orgScope } from '../server/platform/org-scope.ts'
import { deleted } from '../server/platform/responses.ts'
import { newId, newToken, sha } from '../server/platform/secrets.ts'
import { settings } from '../server/platform/settings.ts'
import { requireAdmin, type Caller } from '../server/team/identity.ts'
import { link } from './link.ts'

const bots = async () => (await import('../server/bots/bot-service.ts')).botService
type Row = Selectable<Database['team_computer']>
type Home = { computer_id: string | null }
const CODE_MS = 10 * 60_000
const OLDEST_PROTOCOL = PROTOCOL - 1
const codes = new Map<string, { org: string; memberId: string; expires: number }>()

// Where bots run. A bot with no computer_id runs at home: on Boat for Cloud, next to the server when self-hosted.
export const computers = {
  async list(): Promise<Computer[]> {
    return (await db.selectFrom('team_computer').selectAll().orderBy('created_at').execute()).map(view)
  },

  // The address a bot's computer calls OpenHut on, or undefined at home on a self-hosted server.
  address: ({ computer_id }: Home): string | undefined => config.cloud ?? (computer_id ? settings.address() : undefined),

  // The stream to the runtime on a connected computer.
  open({ id, name }: { id: string; name: string }): Duplex {
    const protocol = link.hello(id)?.protocol
    if (!link.up(id)) throw new HttpError(503, link.updating(id) ? `${name} is updating. Try again in a minute.` : `${name} is offline. It reconnects by itself when it’s back on.`)
    if (protocol === undefined || protocol < OLDEST_PROTOCOL || protocol > PROTOCOL) throw new HttpError(503, `${name} is updating. Try again in a few minutes.`)
    return link.open(id)
  },

  of: (botId: string): Promise<{ id: string; name: string } | undefined> =>
    db.selectFrom('agent').innerJoin('team_computer', 'team_computer.id', 'agent.computer_id').select(['team_computer.id', 'team_computer.name']).where('agent.id', '=', botId).executeTakeFirst(),

  trouble({ id, name }: { id: string; name: string }): string | undefined {
    return link.up(id) ? undefined : `${name} is ${link.updating(id) ? 'updating' : 'offline'}.`
  },

  async requireUp(id: string): Promise<void> {
    const { name } = await find(id)
    const trouble = computers.trouble({ id, name })
    if (trouble) throw new HttpError(409, `${trouble} Move the bot when it’s back.`, { param: 'computerId' })
    if (link.full(id)) throw new HttpError(409, `${name}’s disk is almost full. Free up space, then move the bot.`, { param: 'computerId' })
  },

  command({ actor }: { actor: Caller }): ConnectCommand {
    requireAdmin(actor)
    const server = serverUrl()
    for (const [code, { expires }] of codes) if (expires < Date.now()) codes.delete(code)
    const code = newToken('ohc')
    codes.set(sha(code), { org: orgScope.current(), memberId: actor.id, expires: Date.now() + CODE_MS })
    return { command: `curl -fsSL ${server}/connect | sudo sh -s -- ${code}` }
  },

  async join({ code, key, name, cpus, memoryGb }: JoinComputer): Promise<{ key: string }> {
    const found = codes.get(sha(code))
    codes.delete(sha(code))
    if (!found || found.expires < Date.now()) throw new HttpError(410, 'This command has run out. Copy a new one from OpenHut.')
    return orgScope.run(found.org, async () => {
      const size = { cpus, memory_gb: memoryGb }
      const fresh = newToken('ohk')
      const known = key ? await db.updateTable('team_computer').set({ ...size, key_hash: sha(fresh) }).where('key_hash', '=', sha(key)).returning('id').executeTakeFirst() : undefined
      const adopted = known ?? await db.updateTable('team_computer').set({ ...size, key_hash: sha(fresh) }).where('key_hash', 'is', null).where('name', '=', name).returning('id').executeTakeFirst()
      const id = adopted?.id ?? newId('cmp')
      if (!adopted) await db.insertInto('team_computer').values({ id, name, key_hash: sha(fresh), ...size }).execute()
      emit({ name: 'computer.connected', actor: { id: found.memberId }, target: { type: 'computer', id } })
      return { key: fresh }
    })
  },

  async rename({ actor, id, name }: { actor: Caller; id: string; name: string }): Promise<Computer> {
    requireAdmin(actor)
    await find(id)
    const row = await db.updateTable('team_computer').set({ name }).where('id', '=', id).returningAll().executeTakeFirstOrThrow()
    emit({ name: 'computer.updated', actor, target: { type: 'computer', id } })
    return view(row)
  },

  async remove({ actor, id }: { actor: Caller; id: string }): Promise<Deleted<'computer'>> {
    requireAdmin(actor)
    await find(id)
    const here = await db.selectFrom('agent').select('id').where('computer_id', '=', id).execute()
    for (const bot of here) await (await bots()).leaveComputer({ actor, id: bot.id })
    await db.deleteFrom('team_computer').where('id', '=', id).execute()
    link.refuse(id)
    emit({ name: 'computer.removed', actor, target: { type: 'computer', id } })
    return deleted({ id, object: 'computer' })
  },

  async hold({ key, socket }: { key: string; socket: WebSocket }): Promise<void> {
    const row = await byKey(key)
    if (!row) return socket.close(LINK_REFUSED)
    const { id } = row
    const inOrg = (work: () => Promise<unknown>) => void orgScope.run(row.org_id, work).catch((err: unknown) => log.warn({ event: 'computer.link_failed', computer: id, error: messageOf(err) }))
    link.hold({
      computerId: id,
      socket,
      onHello: (first) => inOrg(async () => {
        await db.updateTable('team_computer').set({ last_used_at: new Date() }).where('id', '=', id).execute()
        if (!first) return
        emit({ name: 'computer.recovered', target: { type: 'computer', id } })
        await (await bots()).syncOn({ id, name: row.name })
      }),
      onGone: () => inOrg(async () => emit({ name: 'computer.failed', target: { type: 'computer', id } })),
    })
  },

  async take({ key, call, socket }: { key: string; call: string; socket: WebSocket }): Promise<void> {
    const row = await byKey(key)
    if (!row) return socket.close(LINK_REFUSED)
    link.take({ computerId: row.id, call, socket })
  },
}

export function serverUrl(): string {
  const address = config.cloud ?? settings.address()
  if (!address) throw new HttpError(409, 'Give OpenHut an HTTPS address first, in Settings › General. Your computer connects to it there.', { param: 'address' })
  return address
}

async function find(id: string): Promise<Row> {
  const row = await db.selectFrom('team_computer').selectAll().where('id', '=', id).executeTakeFirst()
  if (!row) throw new HttpError(404, 'That computer isn\'t connected. It may have been removed.', { param: 'computerId' })
  return row
}

const byKey = (key: string): Promise<{ id: string; name: string; org_id: string } | undefined> =>
  orgScope.everywhere(() => db.selectFrom('team_computer').select(['id', 'name', 'org_id']).where('key_hash', '=', sha(key)).executeTakeFirst())

function view(row: Row): Computer {
  return {
    object: 'computer', id: row.id, name: row.name, cpus: row.cpus, memoryGb: row.memory_gb, createdAt: new Date(row.created_at).toISOString(),
    lastUsedAt: row.last_used_at ? new Date(row.last_used_at).toISOString() : null, state: stateOf(row),
  }
}

function stateOf({ id, key_hash }: Row): Computer['state'] {
  if (!key_hash) return 'outdated'
  const hello = link.hello(id)
  if (!link.up(id)) return link.updating(id) ? 'updating' : 'offline'
  if (hello && hello.setup < SETUP) return 'outdated'
  return link.full(id) ? 'full' : 'connected'
}
