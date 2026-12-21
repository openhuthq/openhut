import '@fastify/websocket'
import { computerService } from './service.ts'
import { IdParams } from '../../server/platform/responses.ts'
import { defineController, securityAccess } from '../../server/platform/security-access.ts'

export const computerRoutes = defineController(async (app) => {
  app.get('/:id/computer', { websocket: true, config: { security: securityAccess.websocket('bot_use') }, schema: { params: IdParams } }, (socket, req) => computerService.events({ socket, req, botId: req.params.id }))
  app.get('/:id/computer/screen', { websocket: true, config: { security: securityAccess.websocket('bot_use') }, schema: { params: IdParams } }, (socket, req) => computerService.screen({ socket, req, botId: req.params.id }))
})
