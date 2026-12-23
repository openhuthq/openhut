import '@fastify/websocket'
import { liveService } from './live-service.ts'
import { defineController, securityAccess } from './security-access.ts'

export const eventsController = defineController(async (app) => {
  app.get('/', { websocket: true, config: { security: securityAccess.websocket('member') } }, (socket, req) => liveService.follow({ socket, req }))
})
