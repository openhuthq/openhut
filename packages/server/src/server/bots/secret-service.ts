import type { Selectable } from 'kysely'
import type { Deleted } from '@openhut/common/api.ts'
import type { AddSecret, BotSecret, SecretPlacement } from '@openhut/common/bots/secret.ts'
import { db } from '../platform/db.ts'
import type { Database } from '../platform/db-schema.ts'
import { deleted } from '../platform/responses.ts'
import { emit, log } from '../platform/events.ts'
import { HttpError, messageOf } from '../platform/http-error.ts'
import { newId, seal, unseal } from '../platform/secrets.ts'
import type { Caller } from '../team/identity.ts'
import { apply } from './apply.ts'
import { botService } from './bot-service.ts'

type Row = Selectable<Database['agent_key']>
export type HeldSecret = { id: string; name: string; hosts: string[]; placement: SecretPlacement; header: string; value: string }

export const secretService = {
  async list({ actor, botId }: { actor: Caller; botId: string }): Promise<BotSecret[]> {
    await botService.requireVisible({ actor, id: botId })
    const rows = await db.selectFrom('agent_key').selectAll().where('agent_id', '=', botId).orderBy('name').execute()
    return rows.map(secretOf)
  },

  async save({ botId, input, value }: { botId: string; input: AddSecret; value: string }): Promise<void> {
    const placement = input.placement ?? 'header'
    await db.insertInto('agent_key').values({ id: newId('sec'), agent_id: botId, name: input.name, hosts: JSON.stringify(input.hosts), placement, header: input.header, value: seal(value) })
      .onConflict((conflict) => conflict.columns(['agent_id', 'name']).doUpdateSet({ hosts: JSON.stringify(input.hosts), placement, header: input.header, value: seal(value) })).execute()
    emit({ name: 'agent_key.saved', target: { type: 'agent_key', id: input.name, agentId: botId } })
    await reapply(botId)
  },

  async replace({ actor, id, value }: { actor: Caller; id: string; value: string }): Promise<BotSecret> {
    const row = await editable({ actor, id })
    const updated = await db.updateTable('agent_key').set({ value: seal(value) }).where('id', '=', row.id).returningAll().executeTakeFirstOrThrow()
    emit({ name: 'agent_key.replaced', actor, target: { type: 'agent_key', id, agentId: row.agent_id } })
    return secretOf(updated)
  },

  async delete({ actor, id }: { actor: Caller; id: string }): Promise<Deleted<'agent_key'>> {
    const row = await editable({ actor, id })
    await db.deleteFrom('agent_key').where('id', '=', row.id).execute()
    emit({ name: 'agent_key.deleted', actor, target: { type: 'agent_key', id, agentId: row.agent_id } })
    await reapply(row.agent_id)
    return deleted({ id, object: 'agent_key' })
  },

  async held({ botId }: { botId: string }): Promise<HeldSecret[]> {
    const rows = await db.selectFrom('agent_key').selectAll().where('agent_id', '=', botId).execute()
    return rows.map((row) => ({ id: row.id, name: row.name, hosts: hostsOf(row), placement: placementOf(row), header: row.header, value: unseal(row.value) }))
  },

  async used({ ids }: { ids: string[] }): Promise<void> {
    if (ids.length) await db.updateTable('agent_key').set({ used_at: new Date() }).where('id', 'in', ids).execute()
  },
}

async function editable({ actor, id }: { actor: Caller; id: string }): Promise<Row> {
  const row = await db.selectFrom('agent_key').selectAll().where('id', '=', id).executeTakeFirst()
  if (!row) throw new HttpError(404, 'That key doesn\'t exist. It may have been removed.')
  await botService.requireOwner({ actor, id: row.agent_id })
  return row
}

async function reapply(botId: string): Promise<void> {
  await apply.request(botId).catch((err: unknown) => log.warn({ event: 'agent.reapply_failed', agent: botId, error: messageOf(err) }))
}

const hostsOf = (row: Pick<Row, 'hosts'>): string[] => JSON.parse(row.hosts) as string[]
const placementOf = (row: Pick<Row, 'placement'>): SecretPlacement => row.placement === 'body' ? 'body' : 'header'

function secretOf(row: Row): BotSecret {
  return {
    id: row.id, object: 'agent_key', agentId: row.agent_id, name: row.name, hosts: hostsOf(row), placement: placementOf(row), header: row.header,
    createdAt: row.created_at.toISOString(), usedAt: row.used_at ? new Date(row.used_at).toISOString() : null,
  }
}
