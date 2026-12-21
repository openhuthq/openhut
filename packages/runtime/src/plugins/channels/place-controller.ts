import { IdParams, listOf } from '../../server/platform/responses.ts'
import { defineController, securityAccess } from '../../server/platform/security-access.ts'
import { channelService } from './channel-service.ts'

export const placeController = defineController(async (app) => {
  app.get('/', ListRequest, async (req) => listOf({ req, data: await channelService.places({ botId: req.params.id }) }))
})

const ListRequest = { config: { security: securityAccess.bot({ level: 'visible', source: { from: 'param' } }) }, schema: { params: IdParams } }
