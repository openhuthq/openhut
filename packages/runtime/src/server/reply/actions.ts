import { asks } from '../../core/asks.ts'
import { agentService } from '../agents/agent-service.ts'
import { channelService } from '../channels/channel-service.ts'
import { log } from '../platform/events.ts'
import { messageOf } from '../platform/http-error.ts'
import { threadService } from '../threads/thread-service.ts'
import { identity, type ChannelUser } from './identity.ts'

const LABEL: Record<string, string> = { discord: 'Discord', slack: 'Slack', telegram: 'Telegram' }
export const ACTION = /^(ask|stop):/

export async function act({ user, agentId, actionId, owner }: { user: ChannelUser; agentId: string; actionId: string; owner?: boolean }): Promise<string | undefined> {
  const [kind = '', id = '', choice = ''] = actionId.split(':')
  try {
    if (kind === 'stop') {
      await threadService.stop({ actor: await agentService.ownerOf({ id: agentId }), id, ...choice && { agentId: choice } })
      return undefined
    }
    const member = owner ? await agentService.ownerOf({ id: agentId }) : await identity.memberOf(user)
    if (!member) {
      const place = LABEL[user.platform] ?? user.platform
      return [
        `OpenHut doesn't know who you are on ${place} yet, so this button can't count your answer.`,
        `Answers here can approve real actions, so only people on your OpenHut team who may answer this card can use it.`,
        `Link your ${place} account once (it opens OpenHut, where you're signed in): ${identity.linkUrl(user)}`,
        'Then press the button again. The link is just for you and works for 15 minutes.',
      ].join('\n')
    }
    await asks.choose({ actor: member, id, choice })
    return undefined
  } catch (err) {
    log.info({ event: 'reply.action_refused', agent: agentId, action: actionId, error: messageOf(err) })
    return messageOf(err)
  }
}

export async function repost(askId: string): Promise<void> {
  const { posts, card } = await asks.posts(askId)
  if (!card) return
  for (const post of posts) {
    await channelService.editCard({ agentId: post.agentId, place: post.place, ref: post.ref, card })
      .catch((err: unknown) => log.warn({ event: 'reply.repost_failed', ask: askId, platform: post.place.platform, error: messageOf(err) }))
  }
}
