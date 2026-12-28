import * as z from 'zod/mini'
import { CONNECTION_TITLES, CreateConnection, CreateConnectionAuthorization, ListConnectionEvents, ListConnectionTools, ReconnectConnection } from '@openhut/common/connections/connection.ts'
import { page } from '../../server/platform/page.ts'
import { IdParams, listOf } from '../../server/platform/responses.ts'
import { defineController, RateLimits, securityAccess } from '../../server/platform/security-access.ts'
import { connectionAuthorizationService } from './connection-authorization-service.ts'
import { connectionEventService } from './connection-event-service.ts'
import { connectionService } from './connection-service.ts'

export const connectionController = defineController(async (app) => {
  app.get('/', { config: { security: securityAccess.member() } }, async (req) => listOf({ req, data: await connectionService.list({ actor: req.actor }) }))

  app.post('/', CreateRequest, async (req) => connectionService.create({ actor: req.actor, ...req.body }))

  app.get('/:id', { config: { security: securityAccess.connection({ level: 'read' }) }, schema: { params: IdParams } }, async (req) => connectionService.get({ actor: req.actor, id: req.params.id }))

  app.get('/:id/repositories', { config: { security: securityAccess.connection({ level: 'read' }) }, schema: { params: IdParams } }, async (req) => connectionService.repositories({ actor: req.actor, id: req.params.id }))

  app.patch('/:id', ReconnectRequest, async (req) => connectionService.reconnect({ actor: req.actor, id: req.params.id, ...req.body }))

  app.delete('/:id', { config: { security: securityAccess.connection({ level: 'manage' }) }, schema: { params: IdParams } }, async (req) => connectionService.delete({ actor: req.actor, id: req.params.id }))
})

export const connectionToolController = defineController(async (app) => {
  app.get('/', ListToolsRequest, async (req) => listOf({ req, data: await connectionService.listTools({ actor: req.actor, connectionId: req.query.connectionId }) }))
})

export const connectionAuthorizationController = defineController(async (app) => {
  app.post('/', AuthorizeRequest, async (req) => connectionAuthorizationService.create({ actor: req.actor, ...req.body }))

  app.get('/callback', { config: { security: securityAccess.public(RateLimits.oauthCallback) }, schema: { querystring: CallbackQuery } }, async (req, reply) => {
    if (!req.query.state && req.query.setup_action === 'request') return reply.type('text/html; charset=utf-8').send(page('GitHub asked the owner to approve it. OpenHut connects once they do.', { close: true }))
    if (!req.query.state && req.query.installation_id) return reply.type('text/html; charset=utf-8').send(page('GitHub is installed. You can close this tab.', { close: true }))
    const { kind, error } = await connectionAuthorizationService.finish(req.query)
    const title = kind ? CONNECTION_TITLES[kind] : 'The service'
    return reply.type('text/html; charset=utf-8').send(page(error ? `${error} Go back to OpenHut and try again.` : `${title} is connected. You can close this tab and go back to OpenHut.`))
  })

  app.get('/:id', { config: { security: securityAccess.member() }, schema: { params: IdParams } }, async (req) => connectionAuthorizationService.get({ actor: req.actor, id: req.params.id }))
})

export const connectionEventController = defineController(async (app) => {
  app.get('/', ListEventsRequest, async (req) => listOf({ req, ...await connectionEventService.list({ actor: req.actor, query: req.query }) }))
})

const CreateRequest = { config: { security: securityAccess.member() }, schema: { body: CreateConnection } }
const ReconnectRequest = { config: { security: securityAccess.connection({ level: 'manage' }) }, schema: { params: IdParams, body: ReconnectConnection } }
const AuthorizeRequest = { config: { security: securityAccess.member() }, schema: { body: CreateConnectionAuthorization } }
const ListToolsRequest = { config: { security: securityAccess.member() }, schema: { querystring: ListConnectionTools } }
const ListEventsRequest = { config: { security: securityAccess.member() }, schema: { querystring: ListConnectionEvents } }
const CallbackQuery = z.object({ state: z.optional(z.string()), code: z.optional(z.string()), error: z.optional(z.string()), installation_id: z.optional(z.string()), setup_action: z.optional(z.string()) })
