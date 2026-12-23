import { CreateAttempt, DefaultModel, ProviderParams, UpdateProvider } from '@openhut/common/models/provider.ts'
import { emit } from '../../server/platform/events.ts'
import { listOf } from '../../server/platform/responses.ts'
import { defineController, securityAccess } from '../../server/platform/security-access.ts'
import { botService } from '../../server/bots/bot-service.ts'
import { providerService } from './provider-service.ts'

export const providerController = defineController(async (app) => {
  app.get('/', { config: { security: securityAccess.member() } }, async (req) => listOf({ req, data: providerService.list() }))

  app.put('/default-model', { config: { security: securityAccess.admin() }, schema: { body: DefaultModel } }, async (req) => providerService.setDefault({ actor: req.actor, model: req.body.model }))

  app.get('/:id', GetRequest, async (req) => providerService.get(req.params))

  app.patch('/:id', UpdateRequest, async (req) => {
    const provider = await providerService.update({ actor: req.actor, id: req.params.id, patch: req.body })
    if (req.body.apiKey) await botService.adoptPlan({ actor: req.actor })
    return provider
  })

  app.post('/:id/attempts', AttemptRequest, async (req, reply) => {
    emit({ name: 'provider.attempted', actor: req.actor, properties: { model: req.params.id, reason: req.body.failed } })
    return reply.code(204).send()
  })

  app.post('/:id/refreshes', AdminParamsRequest, async (req) => providerService.refresh(req.params))

  app.delete('/:id', AdminParamsRequest, async (req) => providerService.disconnect({ actor: req.actor, ...req.params }))
})

const GetRequest = { config: { security: securityAccess.member() }, schema: { params: ProviderParams } }
const AdminParamsRequest = { config: { security: securityAccess.admin() }, schema: { params: ProviderParams } }
const AttemptRequest = { config: { security: securityAccess.admin() }, schema: { params: ProviderParams, body: CreateAttempt } }
const UpdateRequest = { config: { security: securityAccess.admin() }, schema: { params: ProviderParams, body: UpdateProvider } }
