import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { DefaultModel, ProviderParams, UpdateProvider } from '@openhut/common/models/provider.ts'
import { listOf } from '../../server/platform/responses.ts'
import { agentService } from '../../server/agents/agent-service.ts'
import { admin, who } from '../../server/team/identity.ts'
import { providerService } from './provider-service.ts'

export const providerController: FastifyPluginAsyncZod = async (app) => {
  app.get('/', async (req) => {
    await who(req)
    return listOf({ req, data: providerService.list() })
  })

  app.put('/default-model', { schema: { body: DefaultModel } }, async (req) => providerService.setDefault({ actor: await admin(req), model: req.body.model }))

  app.get('/:id', ParamsRequest, async (req) => {
    await who(req)
    return providerService.get(req.params)
  })

  app.patch('/:id', UpdateRequest, async (req) => {
    const actor = await admin(req)
    const provider = await providerService.update({ actor, id: req.params.id, patch: req.body })
    if (req.body.apiKey) await agentService.adoptPlan({ actor })
    return provider
  })

  app.post('/:id/refreshes', ParamsRequest, async (req) => {
    await admin(req)
    return providerService.refresh(req.params)
  })

  app.delete('/:id', ParamsRequest, async (req) => providerService.disconnect({ actor: await admin(req), ...req.params }))
}

const ParamsRequest = { schema: { params: ProviderParams } }
const UpdateRequest = { schema: { params: ProviderParams, body: UpdateProvider } }
