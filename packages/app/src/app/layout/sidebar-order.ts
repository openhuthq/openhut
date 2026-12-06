import { EGGHEAD } from '@openhut/common/agents/profiles.ts'

export function pinned<T extends { agent: { id: string; featured?: boolean } }>(contacts: T[]): T[] {
  const chief = contacts.filter(({ agent }) => agent.id === EGGHEAD.id)
  return [...chief, ...contacts.filter(({ agent }) => agent.id !== EGGHEAD.id && agent.featured)]
}

