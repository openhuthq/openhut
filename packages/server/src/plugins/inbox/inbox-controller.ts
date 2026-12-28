import * as z from 'zod/mini'
import { ListRoutines, UpdateRoutine } from '@openhut/common/routines/routine.ts'
import { CreateWebhook, ListWebhooks, UpdateWebhook } from '@openhut/common/webhooks/webhook.ts'
import { IdParams, listOf } from '../../server/platform/responses.ts'
import { defineController, RateLimits, securityAccess } from '../../server/platform/security-access.ts'
import { BODY_MAX, inboxService } from './inbox-service.ts'
import { routineService } from './routines.ts'

export const routineController = defineController(async (app) => {
  app.get('/', ListRoutinesRequest, async (req) => listOf({ req, data: await routineService.list({ actor: req.actor, botId: req.query.agentId }) }))

  app.patch('/:id', UpdateRoutineRequest, async (req) => routineService.update({ actor: req.actor, id: req.params.id, ...req.body }))

  app.post('/:id/runs', RoutineOwnerRequest, async (req) => routineService.runNow({ actor: req.actor, id: req.params.id }))

  app.delete('/:id', RoutineOwnerRequest, async (req) => routineService.stop({ actor: req.actor, id: req.params.id }))
})

export const webhookController = defineController(async (app) => {
  app.get('/', ListWebhooksRequest, async (req) => listOf({ req, data: await inboxService.webhooks({ actor: req.actor, botId: req.query.agentId }) }))

  app.post('/', CreateWebhookRequest, async (req) => inboxService.createSource({ actor: req.actor, ...req.body }))

  app.get('/:id', WebhookOwnerRequest, async (req) => inboxService.webhook({ actor: req.actor, id: req.params.id }))

  app.patch('/:id', UpdateWebhookRequest, async (req) => inboxService.updateWebhook({ actor: req.actor, id: req.params.id, ...req.body }))

  app.post('/:id/rotations', WebhookOwnerRequest, async (req) => inboxService.rotateSecret({ actor: req.actor, id: req.params.id }))

  app.delete('/:id', WebhookOwnerRequest, async (req) => inboxService.remove({ actor: req.actor, id: req.params.id }))
})

export const inboxReceiver = defineController(async (app) => {
  app.removeAllContentTypeParsers()
  app.addContentTypeParser('*', { parseAs: 'buffer', bodyLimit: BODY_MAX }, (_req, body, done) => done(null, body))

  app.post('/:id', ReceiverRequest, async (req) => inboxService.receive({ id: req.params.id, headers: req.headers, secret: req.query.secret, body: Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0) }))
})

const RoutineOwner = securityAccess.bot({ level: 'owner', source: { from: 'table', table: 'routine' } })
const WebhookOwner = securityAccess.bot({ level: 'owner', source: { from: 'table', table: 'webhook' } })
const ListRoutinesRequest = { config: { security: securityAccess.bot({ level: 'visible', source: { from: 'query' } }) }, schema: { querystring: ListRoutines } }
const UpdateRoutineRequest = { config: { security: RoutineOwner }, schema: { params: IdParams, body: UpdateRoutine } }
const RoutineOwnerRequest = { config: { security: RoutineOwner }, schema: { params: IdParams } }
const ListWebhooksRequest = { config: { security: securityAccess.bot({ level: 'owner', source: { from: 'query' } }) }, schema: { querystring: ListWebhooks } }
const CreateWebhookRequest = { config: { security: securityAccess.bot({ level: 'owner', source: { from: 'body' } }) }, schema: { body: CreateWebhook } }
const UpdateWebhookRequest = { config: { security: WebhookOwner }, schema: { params: IdParams, body: UpdateWebhook } }
const WebhookOwnerRequest = { config: { security: WebhookOwner }, schema: { params: IdParams } }
const ReceiverRequest = { config: { security: securityAccess.webhook({ verifier: 'inbox', rateLimit: RateLimits.webhookInbound }) }, schema: { params: IdParams, querystring: z.object({ secret: z.optional(z.string()) }) } }
