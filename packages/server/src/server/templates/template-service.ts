import type { Selectable } from 'kysely'
import type { Deleted } from '@openhut/common/api.ts'
import type { ConnectionKind } from '@openhut/common/connections/connection.ts'
import type { TeamTemplate } from '@openhut/common/templates.ts'
import { botService } from '../bots/bot-service.ts'
import { db } from '../platform/db.ts'
import { emit } from '../platform/events.ts'
import type { Database } from '../platform/db-schema.ts'
import { HttpError } from '../platform/http-error.ts'
import { newId } from '../platform/secrets.ts'
import type { Caller } from '../team/identity.ts'

type Row = Selectable<Database['template']>

const mayRemove = ({ row, actor }: { row: Row; actor: Caller }): boolean => row.shared_by === actor.email || actor.role !== 'member'

const templateOf = ({ row, actor }: { row: Row; actor: Caller }): TeamTemplate => ({
  id: row.id, object: 'template', name: row.name, face: row.face, summary: row.summary, instructions: row.instructions,
  connections: row.connections as ConnectionKind[], sharedBy: row.shared_by, canRemove: mayRemove({ row, actor }), createdAt: row.created_at.toISOString(),
})

export const templateService = {
  async list({ actor }: { actor: Caller }): Promise<TeamTemplate[]> {
    const rows = await db.selectFrom('template').selectAll().orderBy('created_at', 'desc').execute()
    return rows.map((row) => templateOf({ row, actor }))
  },

  async share({ actor, botId, face }: { actor: Caller; botId: string; face?: string }): Promise<TeamTemplate> {
    const facts = await botService.requireOwner({ actor, id: botId })
    const ids = (facts.control?.grants ?? []).map((grant) => grant.connection)
    const kinds = ids.length ? await db.selectFrom('connection').select('kind').where('id', 'in', ids).execute() : []
    const connections = [...new Set(kinds.map((each) => each.kind))]
    const bot = await botService.get({ actor, id: botId })
    const values = { name: bot.name, face: bot.face ?? face ?? null, summary: bot.about, instructions: facts.value.instructions, connections, shared_by: actor.email, created_at: new Date() }
    const row = await db.insertInto('template').values({ id: newId('tpl'), agent_id: botId, ...values })
      .onConflict((conflict) => conflict.column('agent_id').doUpdateSet(values)).returningAll().executeTakeFirstOrThrow()
    emit({ name: 'template.shared', actor, target: { type: 'template', id: row.id } })
    return templateOf({ row, actor })
  },

  async remove({ actor, id }: { actor: Caller; id: string }): Promise<Deleted<'template'>> {
    const row = await db.selectFrom('template').selectAll().where('id', '=', id).executeTakeFirst()
    if (!row) throw new HttpError(404, 'That template doesn’t exist. It may have been removed.')
    if (!mayRemove({ row, actor })) throw new HttpError(403, `Only ${row.shared_by} or an admin can remove this template.`)
    await db.deleteFrom('template').where('id', '=', id).execute()
    emit({ name: 'template.removed', actor, target: { type: 'template', id } })
    return { id, object: 'template', deleted: true }
  },
}
