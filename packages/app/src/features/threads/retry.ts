type Reply = { id: string; role: string; metadata?: unknown }

export function failedReply(message: Reply): boolean {
  return message.role === 'assistant' && (message.metadata as { failed?: boolean } | undefined)?.failed === true
}

export function retryOf<T extends Reply>({ messages, messageId, lead }: { messages: T[]; messageId: string; lead: string }): { agentId: string; kept: T[] } {
  const at = messages.findIndex((message) => message.id === messageId)
  const id = (messages[at]?.metadata as { agentId?: unknown } | undefined)?.agentId
  return { agentId: typeof id === 'string' ? id : lead, kept: messages.slice(at + 1) }
}

