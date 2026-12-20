import * as z from 'zod'
import { CreateChannel } from '@openhut/common/channels/channel.ts'
import * as mini from 'zod/mini'
import { ask } from '../../core/asks.ts'
import { AskDescription, defineAsk, definePlugin, defineTool, TargetBot } from '../../core/plugin.ts'
import { botService } from '../../server/bots/bot-service.ts'
import { db } from '../../server/platform/db.ts'
import { discordProfile } from '../../server/integrations/discord/profile.ts'
import { channelService } from './channel-service.ts'
import { channelController } from './channel-controller.ts'
import { placeController } from './place-controller.ts'
import { slackReceiver, telegramReceiver } from './inbound-controller.ts'
import { inbound } from './inbound.ts'
import { describeIssues, HttpError } from '../../server/platform/http-error.ts'
import { createTables } from './tables.ts'

const FOR = TargetBot.optional().describe('Another bot on your team whose channel this is, by name. Leave it out for your own.')
const AddChannel = z.object({
  kind: z.enum(['telegram', 'discord']),
  ownerAddress: z.string().max(40).optional().describe('Telegram: your owner\'s numeric Telegram user ID.'),
  open: z.boolean().optional().describe('Telegram: true lets anyone message you; false only your owner and allowed.'),
  allowed: z.array(z.string().max(40)).max(50).default([]).describe('Other Telegram IDs that may message you. For Discord: the channel IDs to answer in.'),
  botToken: z.string().max(200).optional().meta({ secret: true, description: 'For Telegram: the token BotFather gave, like 123456789:AAE…. For Discord: the bot token from the Developer Portal\'s Bot page.' }),
  agent: FOR,
})

export const channels = definePlugin({
  name: 'channels',
  skill: { description: 'Add, change or remove the Telegram, Discord or Slack channels people message you on.' },
  migrate: createTables,
  routes: () => ({ '/api/channels': channelController, '/api/bots/:id/places': placeController, '/inbox/slack': slackReceiver, '/inbox/telegram': telegramReceiver }),
  start: () => {
    inbound.start()
    discordProfile.start()
  },
  tools: {
    channel: defineTool({
      description: 'Ask to add a Telegram or Discord channel (kind), or pass a channel\'s id to change who may message you there (open, allowed) or remove it (remove: true). Slack is added by your owner in OpenHut.',
      input: {
        ...AddChannel.shape,
        kind: AddChannel.shape.kind.optional(),
        allowed: z.array(z.string().max(40)).max(50).optional().describe('Telegram: other IDs that may message you; Discord: the channel IDs to answer in. When changing, the whole new list.'),
        id: z.string().max(40).optional().describe('An existing channel\'s id, from self.'),
        remove: z.boolean().optional().describe('With id: true removes it.'),
        description: AskDescription.optional(),
      },
      run: async ({ id, remove, description, kind, ...rest }, { bot, origin }) => {
        if (id && remove) return ask({ kind: 'remove_channel', input: { id, agent: rest.agent }, description, bot, origin })
        if (id) return ask({ kind: 'update_channel', input: { id, open: rest.open, allowed: rest.allowed, agent: rest.agent }, description, bot, origin })
        if (!kind) return 'Send kind (telegram or discord) to add a channel, or id to change or remove one.'
        return ask({ kind: 'add_channel', input: { kind, ...rest }, description, bot, origin })
      },
    }),
  },
  asks: {
    add_channel: defineAsk({
      input: AddChannel,
      anyone: targeted,
      title: async ({ botId, input: { agent: bot, ...input } }) => {
        const target = await targetOf({ botId, bot })
        newChannel({ botId: target.id, input })
        if (await db.selectFrom('channel').select('id').where('agent_id', '=', target.id).where('kind', '=', input.kind).executeTakeFirst()) throw new HttpError(409, `${bot ? `${target.name} already has` : 'You already have'} ${LABEL[input.kind]}. Ask its owner to remove it in OpenHut first, or ask to change it with channel and its id.`)
        return `Add ${LABEL[input.kind]}${input.open ? ', open to anyone' : ''}${forOf({ bot, target })}`
      },
      run: async ({ actor, ask: { agentId: botId, input: { agent: bot, ...input } } }) => {
        const target = await targetOf({ botId, bot })
        await channelService.create({ actor, ...newChannel({ botId: target.id, input }) }).catch(alreadyDone(409))
        return 'It\'s connected.'
      },
    }),
    update_channel: defineAsk({
      input: z.object({ id: z.string().max(40), open: z.boolean().optional(), allowed: z.array(z.string().max(20)).max(50).optional().describe('The whole new list.'), agent: FOR })
        .refine((change) => change.open !== undefined || change.allowed !== undefined, 'Send open, allowed, or both.'),
      anyone: targeted,
      title: async ({ botId, input: { agent: bot, id } }) => {
        const target = await targetOf({ botId, bot })
        return `Change who can message it on ${LABEL[(await ownChannel({ botId: target.id, id })).kind]}${forOf({ bot, target })}`
      },
      run: async ({ actor, ask: { agentId: botId, input: { id, agent: bot, ...patch } } }) => {
        await ownChannel({ botId: (await targetOf({ botId, bot })).id, id })
        await channelService.update({ actor, id, patch })
        return 'It\'s already in effect.'
      },
    }),
    remove_channel: defineAsk({
      input: z.object({ id: z.string().max(40), agent: FOR }),
      anyone: targeted,
      title: async ({ botId, input: { agent: bot, id } }) => {
        const target = await targetOf({ botId, bot })
        return `Remove ${LABEL[(await ownChannel({ botId: target.id, id })).kind]}${forOf({ bot, target })}`
      },
      run: async ({ actor, ask: { agentId: botId, input: { id, agent: bot } } }) => {
        const target = await targetOf({ botId, bot })
        await ownChannel({ botId: target.id, id }).then(() => channelService.delete({ actor, id })).catch(alreadyDone(404))
        return 'It\'s removed.'
      },
    }),
  },
})

function targeted(input: { agent?: string }): boolean {
  return input.agent !== undefined
}

async function targetOf({ botId, bot }: { botId: string; bot: string | undefined }): Promise<{ id: string; name: string }> {
  return bot === undefined ? { id: botId, name: '' } : botService.named({ from: botId, name: bot })
}

function forOf({ bot, target }: { bot: string | undefined; target: { name: string } }): string {
  return bot === undefined ? '' : ` for ${target.name}`
}

const LABEL = { slack: 'Slack', telegram: 'Telegram', discord: 'Discord' } as const

function newChannel({ botId, input }: { botId: string; input: object }) {
  const parsed = mini.safeParse(CreateChannel, { ...input, agentId: botId })
  if (!parsed.success) throw new HttpError(400, `That channel isn't valid. ${describeIssues(parsed.error.issues)}`)
  return parsed.data
}

async function ownChannel({ botId, id }: { botId: string; id: string }): Promise<{ kind: keyof typeof LABEL }> {
  const channel = await db.selectFrom('channel').select('kind').where('id', '=', id).where('agent_id', '=', botId).executeTakeFirst()
  if (!channel) throw new HttpError(404, `You have no channel ${id}. Call self to see yours.`)
  return channel
}

function alreadyDone(status: number) {
  return (err: unknown) => {
    if (!(err instanceof HttpError) || err.status !== status) throw err
  }
}
