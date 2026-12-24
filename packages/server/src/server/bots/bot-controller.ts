import { CreateBot, CreateGrant, ListGrants, UpdateBot } from '@openhut/common/bots/bot.ts'
import { IdParams, listOf } from '../platform/responses.ts'
import { defineController, securityAccess } from '../platform/security-access.ts'
import { botService } from './bot-service.ts'

export const botController = defineController(async (app) => {
  app.get('/', { config: { security: securityAccess.member() } }, async (req) => listOf({ req, data: await botService.list({ actor: req.actor }) }))

  app.post('/', CreateRequest, async (req) => botService.create({ actor: req.actor, ...req.body }))

  app.get('/:id', { config: { security: securityAccess.bot({ level: 'visible', source: { from: 'param' } }) }, schema: { params: IdParams } }, async (req) => botService.get({ actor: req.actor, id: req.params.id }))

  app.patch('/:id', UpdateRequest, async (req) => {
    const { awake, ...patch } = req.body
    if (awake) await botService.wake({ actor: req.actor, id: req.params.id })
    return Object.keys(patch).length ? botService.update({ actor: req.actor, id: req.params.id, patch }) : botService.get({ actor: req.actor, id: req.params.id })
  })

  app.delete('/:id', { config: { security: securityAccess.bot({ level: 'owner', source: { from: 'param' } }) }, schema: { params: IdParams } }, async (req) => botService.delete({ actor: req.actor, id: req.params.id }))

  app.post('/:id/applies', { config: { security: securityAccess.bot({ level: 'owner', source: { from: 'param' } }) }, schema: { params: IdParams } }, async (req) => botService.retryApply({ actor: req.actor, id: req.params.id }))
  app.delete('/:id/token', { config: { security: securityAccess.bot({ level: 'owner', source: { from: 'param' } }) }, schema: { params: IdParams } }, async (req) => botService.revokeToken({ actor: req.actor, id: req.params.id }))
})

export const grantController = defineController(async (app) => {
  app.get('/', ListGrantsRequest, async (req) => {
    const visible = await botService.visibleIds({ actor: req.actor })
    return listOf({ req, data: (await botService.listGrants({ botId: req.query.agentId, connectionId: req.query.connectionId })).filter((grant) => visible.has(grant.agentId)) })
  })

  app.post('/', CreateGrantRequest, async (req) => botService.createGrant({ actor: req.actor, ...req.body }))

  app.delete('/:id', { config: { security: securityAccess.member() }, schema: { params: IdParams } }, async (req) => botService.deleteGrant({ actor: req.actor, id: req.params.id }))
})

const CreateRequest = { config: { security: securityAccess.member() }, schema: { body: CreateBot } }
const UpdateRequest = { config: { security: securityAccess.bot({ level: 'use', source: { from: 'param' } }) }, schema: { params: IdParams, body: UpdateBot } }
const ListGrantsRequest = { config: { security: securityAccess.member() }, schema: { querystring: ListGrants } }
const CreateGrantRequest = { config: { security: securityAccess.bot({ level: 'owner', source: { from: 'body' } }) }, schema: { body: CreateGrant } }
