import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import '@fastify/websocket'
import { computerService } from './service.ts'
import { IdParams } from '../../server/platform/responses.ts'

export const computerRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/:id/computer', { websocket: true, schema: { params: IdParams } }, (socket, req) => computerService.events({ socket, req, agentId: req.params.id }))
  app.get('/:id/computer/screen', { websocket: true, schema: { params: IdParams } }, (socket, req) => computerService.screen({ socket, req, agentId: req.params.id }))
}
