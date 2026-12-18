import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { PushDevice, UpdatePushSettings } from '@openhut/common/team/push.ts'
import { sessionIdOf, who } from '../../server/team/identity.ts'
import { pushService } from './push-service.ts'

export const pushController: FastifyPluginAsyncZod = async (app) => {
  app.get('/settings', async (req) => pushService.settings({ actor: await who(req) }))
  app.patch('/settings', UpdateRequest, async (req) => pushService.update({ actor: await who(req), patch: req.body }))
  app.post('/devices', DeviceRequest, async (req, reply) => {
    await pushService.register({ actor: await who(req), token: req.body.token, sessionId: await sessionIdOf(req) })
    return reply.code(204).send()
  })
}

const UpdateRequest = { schema: { body: UpdatePushSettings } }
const DeviceRequest = { schema: { body: PushDevice } }
