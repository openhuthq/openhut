import { SlackAdapter } from '@chat-adapter/slack'
import { Chat, ConsoleLogger, emoji } from 'chat'
import type { Work } from '@openhut/common/threads/thread.ts'
import { config } from '../../server/platform/config.ts'
import { threadService, type ThreadPlace } from '../../server/threads/thread-service.ts'
import { workFeed } from '../../server/threads/work.ts'
import { channelService } from '../channels/channel-service.ts'
import { chatState } from './bots.ts'

const quiet = new ConsoleLogger('silent')
const REFRESH_MS = 60_000 // Slack drops a status after two minutes
const bots = new Map<string, { botToken: string; ready: Promise<SlackAdapter> }>()

export function slackBot({ agentId, botToken }: { agentId: string; botToken: string }): Promise<SlackAdapter> {
  const held = bots.get(agentId)
  if (held?.botToken === botToken) return held.ready
  const slack = new SlackAdapter({ botToken, webhookVerifier: () => false, apiUrl: `${config.slackApi}/`, logger: quiet, userName: 'openhut', webClientOptions: { timeout: 5_000, retryConfig: { retries: 2 } } })
  const ready = new Chat({ userName: agentId, adapters: { slack }, state: chatState(agentId), logger: quiet }).initialize().then(() => slack)
  bots.set(agentId, { botToken, ready })
  ready.catch(() => bots.delete(agentId))
  return ready
}

const stepOf = (work?: Work): string => `${work?.calls.findLast((call) => call.status === 'running')?.label ?? 'Thinking'}…`

export async function slackTyping({ threadId, agentId, place }: { threadId: string; agentId: string; place: ThreadPlace }): Promise<() => Promise<void>> {
  const botToken = await channelService.botToken({ agentId, kind: 'slack' })
  if (!botToken) return async () => undefined
  const bot = await slackBot({ agentId, botToken })
  const target = bot.encodeThreadId({ channel: place.chat_id, threadTs: place.thread_id ?? '' })
  const asked = await threadService.unanswered({ threadId, agentId })
  let work: Work | undefined
  let shown = Promise.resolve()
  const show = (status: string) => shown = shown.then(() => bot.startTyping(target, status))
  const unwatch = workFeed.watch({ threadId, agentId, on: (next) => {
    const moved = stepOf(next) !== stepOf(work)
    work = next
    if (moved) void show(stepOf(work))
  } })
  void show(stepOf())
  const timer = setInterval(() => void show(stepOf(work)), REFRESH_MS)
  return async () => {
    clearInterval(timer)
    unwatch()
    await show('')
    const waiting = new Set((await threadService.unanswered({ threadId, agentId })).map((each) => each.id))
    await Promise.all(asked.filter((each) => !waiting.has(each.id)).map(async ({ message }) => {
      const ref = String((message.metadata as { ref?: string } | undefined)?.ref)
      await bot.removeReaction(target, ref, emoji.eyes).catch(() => undefined)
      await bot.addReaction(target, ref, work?.error === undefined ? emoji.check : emoji.warning).catch(() => undefined)
    }))
  }
}
