import { ListBotTools, UpdateBotTools, type BotTool } from '@openhut/common/connections/connection.ts'
import { listOf } from '../platform/responses.ts'
import { defineController, securityAccess } from '../platform/security-access.ts'
import { connectionService } from '../../plugins/connections/connection-service.ts'
import type { Caller } from '../team/identity.ts'
import { permissions } from './permissions.ts'

export const permissionController = defineController(async (app) => {
  app.get('/', ListRequest, async (req) => listOf({ req, data: await botTools({ actor: req.actor, ...req.query }) }))

  app.patch('/', UpdateRequest, async (req) => {
    const { agentId: botId, connectionId, tools, permission } = req.body
    await permissions.set({ actor: req.actor, botId, connectionId: (await connectionService.get({ actor: req.actor, id: connectionId })).id, tools, state: permission })
    return listOf({ req, data: await botTools({ actor: req.actor, agentId: botId, connectionId }) })
  })

  app.delete('/', ResetRequest, async (req) => {
    await permissions.reset({ actor: req.actor, ...req.query })
    return listOf({ req, data: await botTools({ actor: req.actor, ...req.query }) })
  })
})

async function botTools({ actor, agentId: botId, connectionId }: { actor: Caller; agentId: string; connectionId: string }): Promise<BotTool[]> {
  return permissions.list({ botId, connectionId, tools: await connectionService.specs({ actor, connectionId }) })
}

const ListRequest = { config: { security: securityAccess.bot({ level: 'visible', source: { from: 'query' } }) }, schema: { querystring: ListBotTools } }
const UpdateRequest = { config: { security: securityAccess.bot({ level: 'owner', source: { from: 'body' } }) }, schema: { body: UpdateBotTools } }
const ResetRequest = { config: { security: securityAccess.bot({ level: 'owner', source: { from: 'query' } }) }, schema: { querystring: ListBotTools } }
