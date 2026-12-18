import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { ShareTemplate } from '@openhut/common/templates.ts'
import { IdParams, listOf } from '../platform/responses.ts'
import { who } from '../team/identity.ts'
import { templateService } from './template-service.ts'

export const templateController: FastifyPluginAsyncZod = async (app) => {
  app.get('/', async (req) => listOf({ req, data: await templateService.list({ actor: await who(req) }) }))
  app.post('/', ShareRequest, async (req) => templateService.share({ actor: await who(req), agentId: req.body.agent, face: req.body.face }))
  app.delete('/:id', { schema: { params: IdParams } }, async (req) => templateService.remove({ actor: await who(req), id: req.params.id }))
}

const ShareRequest = { schema: { body: ShareTemplate } }
