import type { Agent } from '@openhut/common/agents/agent.ts'
import { EGGHEAD } from '@openhut/common/agents/profiles.ts'

type SidebarAgent = Pick<Agent, 'profile' | 'featured' | 'shared' | 'people'>

export function accessOf(agent: Pick<Agent, 'shared' | 'people'>) {
  if (agent.shared) return 'Whole team'
  return agent.people.length ? 'Specific people' : 'Private'
}

export function isPinned({ agent }: { agent: SidebarAgent }) {
  return agent.profile === EGGHEAD.profile || agent.featured
}

const rank = { Private: 2, 'Specific people': 3, 'Whole team': 4 }

function position(agent: SidebarAgent) {
  if (agent.profile === EGGHEAD.profile) return 0
  if (agent.featured) return 1
  return rank[accessOf(agent)]
}

export function sidebarOrder<T extends { agent: SidebarAgent }>(created: T[]): T[] {
  return [...created].sort((a, b) => position(a.agent) - position(b.agent))
}

type Replied = { agent: SidebarAgent & { id: string }; main?: Ended; threads: Ended[] }
type Ended = { ends: { agentId: string; at: string }[] }

function lastReply({ agent, main, threads }: Replied) {
  const ends = [main, ...threads].flatMap((thread) => thread?.ends ?? [])
  return Math.max(0, ...ends.filter((end) => end.agentId === agent.id).map((end) => Date.parse(end.at)))
}

export function replyOrder<T extends Replied>(contacts: T[]): T[] {
  const loose = contacts.filter((contact) => !isPinned(contact)).sort((a, b) => lastReply(b) - lastReply(a))
  return contacts.filter(isPinned).concat(loose)
}
