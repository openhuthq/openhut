import { ShareTemplate } from '@openhut/common/templates.ts'
import { IdParams, listOf } from '../platform/responses.ts'
import { defineController, securityAccess } from '../platform/security-access.ts'
import { templateService } from './template-service.ts'

export const templateController = defineController(async (app) => {
  app.get('/', { config: { security: securityAccess.member() } }, async (req) => listOf({ req, data: await templateService.list({ actor: req.actor }) }))
  app.post('/', ShareRequest, async (req) => templateService.share({ actor: req.actor, botId: req.body.agent, face: req.body.face }))
  app.delete('/:id', { config: { security: securityAccess.member() }, schema: { params: IdParams } }, async (req) => templateService.remove({ actor: req.actor, id: req.params.id }))
})

const ShareRequest = { config: { security: securityAccess.bot({ level: 'owner', source: { from: 'body', key: 'agent' } }) }, schema: { body: ShareTemplate } }
