type Reply = { id: string; role: string; metadata?: unknown }

export function failedReply(message: Reply): boolean {
  return message.role === 'assistant' && (message.metadata as { failed?: boolean } | undefined)?.failed === true
}

export function retryOf<T extends Reply>({ messages, messageId, lead }: { messages: T[]; messageId: string; lead: string }): { agentId: string; kept: T[] } {
  const at = messages.findIndex((message) => message.id === messageId)
  const id = (messages[at]?.metadata as { agentId?: unknown } | undefined)?.agentId
  return { agentId: typeof id === 'string' ? id : lead, kept: messages.slice(at + 1) }
}


export function withSaved<T extends Reply>({ live, stored, streaming, kept }: { live: T[]; stored: T[]; streaming: boolean; kept: T[] }): { all: T[]; saved: T[] } {
  const known = new Set([...live, ...kept].map((message) => message.id))
  const saved = streaming ? stored.filter((message) => message.role === 'assistant' && !known.has(message.id)) : []
  if (!saved.length) return { all: live, saved }
  const tail = live.at(-1)?.role === 'assistant' ? live.length - 1 : live.length
  return { all: [...live.slice(0, tail), ...saved, ...live.slice(tail)], saved }
}
