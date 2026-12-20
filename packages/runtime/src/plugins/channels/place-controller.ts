import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { botService } from '../../server/bots/bot-service.ts'
import { IdParams, listOf } from '../../server/platform/responses.ts'
import { who } from '../../server/team/identity.ts'
import { channelService } from './channel-service.ts'

export const placeController: FastifyPluginAsyncZod = async (app) => {
  app.get('/', ListRequest, async (req) => {
    await botService.get({ actor: await who(req), id: req.params.id })
    return listOf({ req, data: await channelService.places({ botId: req.params.id }) })
  })
}

const ListRequest = { schema: { params: IdParams } }
