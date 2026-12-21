import { botService } from '../../server/bots/bot-service.ts'
import { CreateChannel, ListChannels, UpdateChannel } from '@openhut/common/channels/channel.ts'
import { IdParams, listOf } from '../../server/platform/responses.ts'
import { defineController, securityAccess } from '../../server/platform/security-access.ts'
import { channelService } from './channel-service.ts'

export const channelController = defineController(async (app) => {
  app.get('/', ListRequest, async (req) => {
    const visible = await botService.visibleIds({ actor: req.actor })
    return listOf({ req, data: (await channelService.list(req.query)).filter((channel) => visible.has(channel.agentId)) })
  })

  app.post('/', CreateRequest, async (req) => channelService.create({ actor: req.actor, ...req.body }))

  app.get('/:id/conversations', OwnerChannelRequest, async (req) => listOf({ req, data: await channelService.conversations({ actor: req.actor, id: req.params.id }) }))

  app.get('/:id', VisibleChannelRequest, async (req) => channelService.get({ actor: req.actor, id: req.params.id }))

  app.patch('/:id', UpdateRequest, async (req) => channelService.update({ actor: req.actor, id: req.params.id, patch: req.body }))

  app.post('/:id/telegram-invites', OwnerChannelRequest, async (req) => channelService.telegramInvite({ actor: req.actor, id: req.params.id }))

  app.post('/:id/profile-syncs', OwnerChannelRequest, async (req) => channelService.syncProfile({ actor: req.actor, id: req.params.id }))

  app.delete('/:id', OwnerChannelRequest, async (req) => channelService.delete({ actor: req.actor, id: req.params.id }))
})

const ChannelVisible = securityAccess.bot({ level: 'visible', source: { from: 'table', table: 'channel' } })
const ChannelOwner = securityAccess.bot({ level: 'owner', source: { from: 'table', table: 'channel' } })
const ListRequest = { config: { security: securityAccess.member() }, schema: { querystring: ListChannels } }
const CreateRequest = { config: { security: securityAccess.bot({ level: 'owner', source: { from: 'body' } }) }, schema: { body: CreateChannel } }
const VisibleChannelRequest = { config: { security: ChannelVisible }, schema: { params: IdParams } }
const OwnerChannelRequest = { config: { security: ChannelOwner }, schema: { params: IdParams } }
const UpdateRequest = { config: { security: ChannelOwner }, schema: { params: IdParams, body: UpdateChannel } }
