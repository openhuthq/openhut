type Reply = { id: string; role: string; metadata?: unknown }

export function failedReply(message: Reply): boolean {
  return message.role === 'assistant' && (message.metadata as { failed?: boolean } | undefined)?.failed === true
}
