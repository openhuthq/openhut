import { ListBotSecrets, ReplaceSecretValue } from '@openhut/common/bots/secret.ts'
import { IdParams, listOf } from '../platform/responses.ts'
import { defineController, securityAccess } from '../platform/security-access.ts'
import { secretService } from './secret-service.ts'

export const secretController = defineController(async (app) => {
  app.get('/', ListRequest, async (req) => listOf({ req, data: await secretService.list({ actor: req.actor, botId: req.query.agentId }) }))

  app.patch('/:id', ReplaceRequest, async (req) => secretService.replace({ actor: req.actor, id: req.params.id, value: req.body.value }))

  app.delete('/:id', DeleteRequest, async (req) => secretService.delete({ actor: req.actor, id: req.params.id }))
})

const ListRequest = { config: { security: securityAccess.bot({ level: 'visible', source: { from: 'query' } }) }, schema: { querystring: ListBotSecrets } }
const ReplaceRequest = { config: { security: securityAccess.bot({ level: 'owner', source: { from: 'table', table: 'agent_key' } }) }, schema: { params: IdParams, body: ReplaceSecretValue } }
const DeleteRequest = { config: { security: securityAccess.bot({ level: 'owner', source: { from: 'table', table: 'agent_key' } }) }, schema: { params: IdParams } }
