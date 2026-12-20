import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { CreateBot, CreateGrant, ListGrants, UpdateBot } from '@openhut/common/bots/bot.ts'
import { IdParams, listOf } from '../platform/responses.ts'
import { requireSignIn, who } from '../team/identity.ts'
import { botService } from './bot-service.ts'

export const botController: FastifyPluginAsyncZod = async (app) => {
  app.get('/', async (req) => listOf({ req, data: await botService.list({ actor: await who(req) }) }))

  app.post('/', CreateRequest, async (req) => botService.create({ actor: await who(req), ...req.body }))

  app.get('/:id', { schema: { params: IdParams } }, async (req) => botService.get({ actor: await who(req), id: req.params.id }))

  app.patch('/:id', UpdateRequest, async (req) => {
    const actor = await who(req)
    const { awake, ...patch } = req.body
    if (awake) await botService.wake({ actor, id: req.params.id })
    return Object.keys(patch).length ? botService.update({ actor, id: req.params.id, patch }) : botService.get({ actor, id: req.params.id })
  })

  app.delete('/:id', { schema: { params: IdParams } }, async (req) => botService.delete({ actor: await who(req), id: req.params.id }))

  app.post('/:id/applies', { schema: { params: IdParams } }, async (req) => botService.retryApply({ actor: await who(req), id: req.params.id }))
  app.delete('/:id/token', { schema: { params: IdParams } }, async (req) => botService.revokeToken({ actor: await who(req), id: req.params.id }))
}

export const grantController: FastifyPluginAsyncZod = async (app) => {
  app.get('/', ListGrantsRequest, async (req) => {
    const visible = await botService.visibleIds({ actor: await who(req) })
    return listOf({ req, data: (await botService.listGrants(req.query)).filter((grant) => visible.has(grant.agentId)) })
  })

  app.post('/', CreateGrantRequest, async (req) => botService.createGrant({ actor: await who(req), ...req.body }))

  app.delete('/:id', { schema: { params: IdParams } }, async (req) => botService.deleteGrant({ actor: await who(req), id: req.params.id }))
}

const CreateRequest = { schema: { body: CreateBot } }
const UpdateRequest = { schema: { params: IdParams, body: UpdateBot } }
const ListGrantsRequest = { onRequest: requireSignIn, schema: { querystring: ListGrants } }
const CreateGrantRequest = { schema: { body: CreateGrant } }
