import { UpdateMemory } from '@openhut/common/bots/memory.ts'
import { memoryService } from './memory-service.ts'
import { IdParams } from '../platform/responses.ts'
import { defineController, securityAccess } from '../platform/security-access.ts'

export const memoryController = defineController(async (app) => {
  app.get('/:id/memory', { config: { security: securityAccess.bot({ level: 'visible', source: { from: 'param' } }) }, schema: { params: IdParams } }, async (req) => memoryService.get({ actor: req.actor, botId: req.params.id }))

  app.patch('/:id/memory', UpdateRequest, async (req) => memoryService.update({ actor: req.actor, botId: req.params.id, patch: req.body }))
})

const UpdateRequest = { config: { security: securityAccess.bot({ level: 'owner', source: { from: 'param' } }) }, schema: { params: IdParams, body: UpdateMemory } }
