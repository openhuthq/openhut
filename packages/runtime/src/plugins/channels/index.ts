import * as z from 'zod'
import { CreateChannel } from '@openhut/common/channels/channel.ts'
import * as mini from 'zod/mini'
import { defineAsk, definePlugin, TargetAgent } from '../../core/plugin.ts'
import { agentService } from '../../server/agents/agent-service.ts'
import { db } from '../../server/platform/db.ts'
import { discordProfile } from '../../server/integrations/discord/profile.ts'
import { channelService } from '../../server/channels/channel-service.ts'
import { channelController } from '../../server/channels/channel-controller.ts'
import { placeController } from '../../server/channels/place-controller.ts'
import { slackReceiver, telegramReceiver } from '../../server/channels/inbound-controller.ts'
import { inbound } from '../../server/channels/inbound.ts'
import { describeIssues, HttpError } from '../../server/platform/http-error.ts'
import { createTables } from './tables.ts'

const FOR = TargetAgent.optional().describe('Another agent on your team whose channel this is, by name. Leave it out for your own.')

export const channels = definePlugin({
  name: 'channels',
  skill: { description: 'Add, change or remove the Telegram, Discord or Slack channels people message you on.' },
  migrate: createTables,
  routes: () => ({ '/api/channels': channelController, '/api/agents/:id/places': placeController, '/inbox/slack': slackReceiver, '/inbox/telegram': telegramReceiver }),
  start: () => {
    inbound.start()
    discordProfile.start()
  },
  asks: {
    add_channel: defineAsk({
      input: z.object({
        kind: z.enum(['telegram', 'discord']),
        ownerAddress: z.string().max(40).optional().describe('Telegram: your owner\'s numeric Telegram user ID.'),
        open: z.boolean().optional().describe('Telegram: true lets anyone message you; false only your owner and allowed.'),
        allowed: z.array(z.string().max(40)).max(50).default([]).describe('Other Telegram IDs that may message you. For Discord: the channel IDs to answer in.'),
        botToken: z.string().max(200).optional().meta({ secret: true, description: 'For Telegram: the token BotFather gave, like 123456789:AAE…. For Discord: the bot token from the Developer Portal\'s Bot page.' }),
        agent: FOR,
      }),
      anyone: targeted,
      tool: 'Ask to add Telegram or Discord, so people can message you there. Slack needs a Slack app, so your owner adds it in OpenHut.',
      title: async ({ agentId, input: { agent, ...input } }) => {
        const target = await targetOf({ agentId, agent })
        newChannel({ agentId: target.id, input })
        if (await db.selectFrom('channel').select('id').where('agent_id', '=', target.id).where('kind', '=', input.kind).executeTakeFirst()) throw new HttpError(409, `${agent ? `${target.name} already has` : 'You already have'} ${LABEL[input.kind]}. Ask its owner to remove it in OpenHut first, or ask to change it with update_channel.`)
        return `Add ${LABEL[input.kind]}${input.open ? ', open to anyone' : ''}${forOf({ agent, target })}`
      },
      run: async ({ actor, ask: { agentId, input: { agent, ...input } } }) => {
        const target = await targetOf({ agentId, agent })
        await channelService.create({ actor, ...newChannel({ agentId: target.id, input }) }).catch(alreadyDone(409))
        return 'It\'s connected.'
      },
    }),
    update_channel: defineAsk({
      input: z.object({ id: z.string().max(40), open: z.boolean().optional(), allowed: z.array(z.string().max(20)).max(50).optional().describe('The whole new list.'), agent: FOR })
        .refine((change) => change.open !== undefined || change.allowed !== undefined, 'Send open, allowed, or both.'),
      anyone: targeted,
      tool: 'Ask to change who can message you on one of your channels.',
      title: async ({ agentId, input: { agent, id } }) => {
        const target = await targetOf({ agentId, agent })
        return `Change who can message it on ${LABEL[(await ownChannel({ agentId: target.id, id })).kind]}${forOf({ agent, target })}`
      },
      run: async ({ actor, ask: { agentId, input: { id, agent, ...patch } } }) => {
        await ownChannel({ agentId: (await targetOf({ agentId, agent })).id, id })
        await channelService.update({ actor, id, patch })
        return 'It\'s already in effect.'
      },
    }),
    remove_channel: defineAsk({
      input: z.object({ id: z.string().max(40), agent: FOR }),
      anyone: targeted,
      tool: 'Ask to remove one of your channels.',
      title: async ({ agentId, input: { agent, id } }) => {
        const target = await targetOf({ agentId, agent })
        return `Remove ${LABEL[(await ownChannel({ agentId: target.id, id })).kind]}${forOf({ agent, target })}`
      },
      run: async ({ actor, ask: { agentId, input: { id, agent } } }) => {
        const target = await targetOf({ agentId, agent })
        await ownChannel({ agentId: target.id, id }).then(() => channelService.delete({ actor, id })).catch(alreadyDone(404))
        return 'It\'s removed.'
      },
    }),
  },
})

function targeted(input: { agent?: string }): boolean {
  return input.agent !== undefined
}

async function targetOf({ agentId, agent }: { agentId: string; agent: string | undefined }): Promise<{ id: string; name: string }> {
  return agent === undefined ? { id: agentId, name: '' } : agentService.named({ from: agentId, name: agent })
}

function forOf({ agent, target }: { agent: string | undefined; target: { name: string } }): string {
  return agent === undefined ? '' : ` for ${target.name}`
}

const LABEL = { slack: 'Slack', telegram: 'Telegram', discord: 'Discord' } as const

function newChannel({ agentId, input }: { agentId: string; input: object }) {
  const parsed = mini.safeParse(CreateChannel, { ...input, agentId })
  if (!parsed.success) throw new HttpError(400, `That channel isn't valid. ${describeIssues(parsed.error.issues)}`)
  return parsed.data
}

async function ownChannel({ agentId, id }: { agentId: string; id: string }): Promise<{ kind: keyof typeof LABEL }> {
  const channel = await db.selectFrom('channel').select('kind').where('id', '=', id).where('agent_id', '=', agentId).executeTakeFirst()
  if (!channel) throw new HttpError(404, `You have no channel ${id}. Call get_self to see yours.`)
  return channel
}

function alreadyDone(status: number) {
  return (err: unknown) => {
    if (!(err instanceof HttpError) || err.status !== status) throw err
  }
}
