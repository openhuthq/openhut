type Reply = { id: string; role: string; metadata?: unknown }

export function retryableReply(message: Reply): boolean {
  const meta = message.metadata as { failed?: boolean; stopped?: boolean } | undefined
  return message.role === 'assistant' && (meta?.failed === true || meta?.stopped === true)
}
