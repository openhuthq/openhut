import '@fastify/websocket'
import * as z from 'zod/mini'
import { computerService } from './service.ts'
import { IdParams } from '../../server/platform/responses.ts'
import { defineController, securityAccess } from '../../server/platform/security-access.ts'

const ComputerQuery = z.object({ open: z.optional(z.string()) })
const ViewQuery = z.object({ interactive: z.optional(z.string()) })

export const computerRoutes = defineController(async (app) => {
  app.get('/:id/computer', { websocket: true, config: { security: securityAccess.websocket('bot_use') }, schema: { params: IdParams, querystring: ComputerQuery } }, (socket, req) =>
    computerService.events({ socket, req, botId: req.params.id, open: req.query.open === '1' }),
  )

  app.get('/:id/computer/view', { config: { security: securityAccess.bot({ level: 'use', source: { from: 'param' } }) }, schema: { params: IdParams, querystring: ViewQuery } }, async (req, reply) => {
    const html = await computerService.view({ req, botId: req.params.id, interactive: req.query.interactive === 'true' })
    return reply.type('text/html; charset=utf-8').send(html)
  })

  app.get('/:id/computer/cast', { websocket: true, config: { security: securityAccess.websocket('bot_use') }, schema: { params: IdParams } }, (socket, req) => {
    const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : ''
    return computerService.cast({ socket, req, botId: req.params.id, query })
  })
})
