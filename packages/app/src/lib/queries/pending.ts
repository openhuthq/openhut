export function withPending<T extends { id: string }>({ agents, pending }: { agents: T[] | undefined; pending: { id: string; body: Partial<T> }[] }): T[] | undefined {
  if (!agents || !pending.length) return agents
  return agents.map((agent) => pending.reduce((shown, change) => change.id === agent.id ? { ...shown, ...change.body } : shown, agent))
}
