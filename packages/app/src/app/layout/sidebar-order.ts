import { EGGHEAD } from '@openhut/common/agents/profiles.ts'

export function pinned<T extends { agent: { id: string; featured?: boolean } }>(contacts: T[]): T[] {
  const chief = contacts.filter(({ agent }) => agent.id === EGGHEAD.id)
  return [...chief, ...contacts.filter(({ agent }) => agent.id !== EGGHEAD.id && agent.featured)]
}

export function conversations<R, C>({ threads, agents }: { threads: { at: string; row: R }[]; agents: { at: string; contact: C }[] }): ({ at: string; row: R } | { at: string; contact: C })[] {
  return [...threads, ...agents].sort((one, other) => Date.parse(other.at) - Date.parse(one.at))
}
