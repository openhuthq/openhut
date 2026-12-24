import type { Bot } from '@openhut/common/bots/bot.ts'

type SidebarBot = Pick<Bot, 'featured' | 'shared' | 'people'>

export function accessOf(bot: Pick<Bot, 'shared' | 'people'>) {
  if (bot.shared) return 'Whole team'
  return bot.people.length ? 'Specific people' : 'Private'
}

export function isPinned({ agent: bot }: { agent: SidebarBot }) {
  return bot.featured
}

const rank = { Private: 2, 'Specific people': 3, 'Whole team': 4 }

function position(bot: SidebarBot) {
  if (bot.featured) return 1
  return rank[accessOf(bot)]
}

export function sidebarOrder<T extends { agent: SidebarBot }>(created: T[]): T[] {
  return [...created].sort((a, b) => position(a.agent) - position(b.agent))
}

type Replied = { agent: SidebarBot & { id: string; createdAt?: string }; main?: Ended; threads: Ended[] }
type Ended = { agentId?: string; createdAt?: string; ends: { agentId: string; at: string }[] }

function lastReply({ agent: bot, main, threads }: Replied) {
  const ends = [main, ...threads].flatMap((thread) => thread?.ends ?? [])
  // A new job lifts its bot at once, before the bot's first reply.
  const started = threads.flatMap((thread) => thread.agentId === bot.id && thread.createdAt ? [Date.parse(thread.createdAt)] : [])
  return Math.max(0, ...started, ...ends.filter((end) => end.agentId === bot.id).map((end) => Date.parse(end.at)))
}

export function replyOrder<T extends Replied>(contacts: T[]): T[] {
  const loose = contacts.filter((contact) => !isPinned(contact)).sort((a, b) => {
    const order = lastReply(b) - lastReply(a)
    if (order || !a.agent.createdAt || !b.agent.createdAt) return order
    return Date.parse(a.agent.createdAt) - Date.parse(b.agent.createdAt) || a.agent.id.localeCompare(b.agent.id)
  })
  return contacts.filter(isPinned).concat(loose)
}
