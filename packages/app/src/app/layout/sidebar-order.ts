import { botOrder } from '@openhut/common/threads/bot-order.ts'
import type { LiveBotBoard } from '@openhut/common/live.ts'
import type { Bot } from '@openhut/common/bots/bot.ts'
import type { SourcedThread } from '@/lib/places'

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

type Entry = { agent: SidebarBot & Pick<Bot, 'id' | 'createdAt'>; main?: SourcedThread; threads: SourcedThread[] }

export function activityOrder<T extends Entry>({ contacts, boards }: { contacts: T[]; boards: ReadonlyMap<string, LiveBotBoard> }) {
  const threads = contacts.flatMap(({ main, threads }) => main && !threads.includes(main) ? [main, ...threads] : threads)
  const { compare, working } = botOrder({ threads, boards })
  return contacts.map(contact => ({ ...contact, working: working.has(contact.agent.id) })).sort((a, b) => compare(a.agent, b.agent))
}
