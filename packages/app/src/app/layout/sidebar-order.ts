import { EGGHEAD } from '@openhut/common/agents/profiles.ts'

export function pinned<T extends { agent: { id: string; featured?: boolean; profile?: string | null } }>(contacts: T[]): T[] {
  const chief = contacts.filter(({ agent }) => agent.profile === EGGHEAD.profile)
  return [...chief, ...contacts.filter(({ agent }) => agent.profile !== EGGHEAD.profile && agent.featured)]
}

