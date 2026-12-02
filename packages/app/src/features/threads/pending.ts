type Said = { role: string; metadata?: unknown }

const metaOf = (message: Said) => (message.metadata ?? {}) as { to?: unknown; agentId?: unknown }

export function pendingAgents({ messages, lead }: { messages: Said[]; lead: string }): string[] {
  const asked = messages.map((message) => message.role).lastIndexOf('user')
  if (asked < 0) return []
  const to = metaOf(messages[asked]).to
  const addressed = Array.isArray(to) && to.length ? to.filter((id): id is string => typeof id === 'string') : [lead]
  const answered = new Set(messages.slice(asked + 1).filter((message) => message.role === 'assistant').map((message) => {
    const id = metaOf(message).agentId
    return typeof id === 'string' ? id : lead
  }))
  return addressed.filter((id) => !answered.has(id))
}
