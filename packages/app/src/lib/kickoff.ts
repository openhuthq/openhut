import { openhut } from '@/lib/openhut'

const TRIES = 3
const PAUSE_MS = 3_000
const waiting = new Map<string, string>()

export function holdKickoff({ botId, text }: { botId: string; text: string }): void {
  waiting.set(botId, text)
}

// Only bots just created through Customize first have a pending kickoff,
// including templates without an initial message. A draft URL alone is insufficient.
export function hasPendingKickoff(botId: string): boolean {
  return waiting.has(botId)
}

export function discardKickoff(botId: string): void {
  waiting.delete(botId)
}

export function releaseKickoff(botId: string): void {
  const text = waiting.get(botId)
  waiting.delete(botId)
  if (text) void kickoff({ botId, text })
}

export async function kickoff({ botId, text }: { botId: string; text: string }): Promise<void> {
  const message = { id: crypto.randomUUID(), role: 'user', parts: [{ type: 'text', text }] }
  const body = JSON.stringify({ trigger: 'submit-message', message })
  for (let tries = 1; tries <= TRIES; tries++) {
    const response = await openhut.fetch({ path: `/api/threads/${encodeURIComponent(botId)}/messages`, init: { method: 'POST', headers: { 'content-type': 'application/json' }, body } }).catch(() => undefined)
    await response?.body?.cancel().catch(() => undefined)
    if (response?.ok) return
    await new Promise((resolve) => setTimeout(resolve, PAUSE_MS))
  }
}
