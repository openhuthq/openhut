import { ListSkills, UpdateSkill } from '@openhut/common/bots/skill.ts'
import { IdParams, listOf } from '../../server/platform/responses.ts'
import { defineController, securityAccess } from '../../server/platform/security-access.ts'
import { skillService } from './skill-service.ts'

export const skillController = defineController(async (app) => {
  app.get('/', ListRequest, async (req) => listOf({ req, data: await skillService.list({ actor: req.actor, botId: req.query.agentId }) }))

  app.get('/:id', { config: { security: securityAccess.member() }, schema: { params: IdParams } }, async (req) => skillService.get({ actor: req.actor, id: req.params.id }))

  app.patch('/:id', UpdateRequest, async (req) => skillService.update({ actor: req.actor, id: req.params.id, patch: req.body }))

  app.delete('/:id', { config: { security: securityAccess.member() }, schema: { params: IdParams } }, async (req) => skillService.delete({ actor: req.actor, id: req.params.id }))
})

const ListRequest = { config: { security: securityAccess.bot({ level: 'visible', source: { from: 'query' } }) }, schema: { querystring: ListSkills } }
const UpdateRequest = { config: { security: securityAccess.member() }, schema: { params: IdParams, body: UpdateSkill } }
