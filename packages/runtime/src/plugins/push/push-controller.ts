import { PushDevice, UpdatePushSettings } from '@openhut/common/team/push.ts'
import { defineController, securityAccess } from '../../server/platform/security-access.ts'
import { sessionIdOf } from '../../server/team/identity.ts'
import { pushService } from './push-service.ts'

export const pushController = defineController(async (app) => {
  app.get('/settings', { config: { security: securityAccess.member() } }, async (req) => pushService.settings({ actor: req.actor }))
  app.patch('/settings', UpdateRequest, async (req) => pushService.update({ actor: req.actor, patch: req.body }))
  app.post('/devices', DeviceRequest, async (req, reply) => {
    await pushService.register({ actor: req.actor, token: req.body.token, sessionId: await sessionIdOf(req) })
    return reply.code(204).send()
  })
})

const UpdateRequest = { config: { security: securityAccess.member() }, schema: { body: UpdatePushSettings } }
const DeviceRequest = { config: { security: securityAccess.member() }, schema: { body: PushDevice } }
