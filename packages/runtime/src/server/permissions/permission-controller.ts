import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { ListBotTools, UpdateBotTools, type BotTool } from '@openhut/common/connections/connection.ts'
import { listOf } from '../platform/responses.ts'
import { botService } from '../bots/bot-service.ts'
import { connectionService } from '../../plugins/connections/connection-service.ts'
import { who, type Caller } from '../team/identity.ts'
import { permissions } from './permissions.ts'

export const permissionController: FastifyPluginAsyncZod = async (app) => {
  app.get('/', ListRequest, async (req) => {
    const actor = await who(req)
    await botService.requireVisible({ actor, id: req.query.agentId })
    return listOf({ req, data: await botTools({ actor, ...req.query }) })
  })

  app.patch('/', UpdateRequest, async (req) => {
    const actor = await who(req)
    const { agentId: botId, connectionId, tools, permission } = req.body
    await botService.requireOwner({ actor, id: botId })
    await permissions.set({ actor, botId, connectionId: (await connectionService.get({ actor, id: connectionId })).id, tools, state: permission })
    return listOf({ req, data: await botTools({ actor, agentId: botId, connectionId }) })
  })

  app.delete('/', ListRequest, async (req) => {
    const actor = await who(req)
    await botService.requireOwner({ actor, id: req.query.agentId })
    await permissions.reset({ actor, ...req.query })
    return listOf({ req, data: await botTools({ actor, ...req.query }) })
  })
}

async function botTools({ actor, agentId: botId, connectionId }: { actor: Caller; agentId: string; connectionId: string }): Promise<BotTool[]> {
  return permissions.list({ botId, connectionId, tools: await connectionService.specs({ actor, connectionId }) })
}

const ListRequest = { schema: { querystring: ListBotTools } }
const UpdateRequest = { schema: { body: UpdateBotTools } }
