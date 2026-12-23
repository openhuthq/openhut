import { SlackAdapter } from '@chat-adapter/slack'
import { Chat, ConsoleLogger, emoji } from 'chat'
import type { Work } from '@openhut/common/threads/thread.ts'
import { config } from '../../server/platform/config.ts'
import { threadService, type ThreadPlace } from '../../server/threads/thread-service.ts'
import { workFeed } from '../../server/threads/work.ts'
import { channelService } from '../channels/channel-service.ts'
import { chatState } from './discord-bots.ts'

const quiet = new ConsoleLogger('silent')
const REFRESH_MS = 60_000 // Slack drops a status after two minutes
const slackApps = new Map<string, { botToken: string; ready: Promise<SlackAdapter> }>()

export function slackAppFor({ botId, botToken }: { botId: string; botToken: string }): Promise<SlackAdapter> {
  const held = slackApps.get(botId)
  if (held?.botToken === botToken) return held.ready
  const slack = new SlackAdapter({ botToken, webhookVerifier: () => false, apiUrl: `${config.slackApi}/`, logger: quiet, userName: 'openhut', webClientOptions: { timeout: 5_000, retryConfig: { retries: 2 } } })
  const ready = new Chat({ userName: botId, adapters: { slack }, state: chatState(botId), logger: quiet }).initialize().then(() => slack)
  slackApps.set(botId, { botToken, ready })
  ready.catch(() => slackApps.delete(botId))
  return ready
}

const stepOf = (work?: Work): string => `${work?.calls.findLast((call) => call.status === 'running')?.label ?? 'Thinking'}…`

export async function slackTyping({ threadId, botId, place }: { threadId: string; botId: string; place: ThreadPlace }): Promise<() => Promise<void>> {
  const botToken = await channelService.botToken({ botId, kind: 'slack' })
  if (!botToken) return async () => undefined
  const slackApp = await slackAppFor({ botId, botToken })
  const target = slackApp.encodeThreadId({ channel: place.chat_id, threadTs: place.thread_id ?? '' })
  const asked = await threadService.unanswered({ threadId, botId })
  let work: Work | undefined
  let shown = Promise.resolve()
  const show = (status: string) => shown = shown.then(() => slackApp.startTyping(target, status))
  const unwatch = workFeed.watch({ threadId, botId, on: (next) => {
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
    const waiting = new Set((await threadService.unanswered({ threadId, botId })).map((each) => each.id))
    await Promise.all(asked.filter((each) => !waiting.has(each.id)).map(async ({ message }) => {
      const ref = String((message.metadata as { ref?: string } | undefined)?.ref)
      await slackApp.removeReaction(target, ref, emoji.eyes).catch(() => undefined)
      await slackApp.addReaction(target, ref, work?.error === undefined ? emoji.check : emoji.warning).catch(() => undefined)
    }))
  }
}
