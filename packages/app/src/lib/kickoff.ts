import { openhut } from '@/lib/openhut'

const TRIES = 3
const PAUSE_MS = 3_000
const waiting = new Map<string, string>()

export function holdKickoff({ agentId, text }: { agentId: string; text: string }): void {
  waiting.set(agentId, text)
}

// Only agents just created through Customize first have a pending kickoff,
// including templates without an initial message. A draft URL alone is insufficient.
export function hasPendingKickoff(agentId: string): boolean {
  return waiting.has(agentId)
}

export function discardKickoff(agentId: string): void {
  waiting.delete(agentId)
}

export function releaseKickoff(agentId: string): void {
  const text = waiting.get(agentId)
  waiting.delete(agentId)
  if (text) void kickoff({ agentId, text })
}

export async function kickoff({ agentId, text }: { agentId: string; text: string }): Promise<void> {
  const message = { id: crypto.randomUUID(), role: 'user', parts: [{ type: 'text', text }] }
  const body = JSON.stringify({ trigger: 'submit-message', message })
  for (let tries = 1; tries <= TRIES; tries++) {
    const response = await openhut.fetch({ path: `/api/threads/${encodeURIComponent(agentId)}/messages`, init: { method: 'POST', headers: { 'content-type': 'application/json' }, body } }).catch(() => undefined)
    await response?.body?.cancel().catch(() => undefined)
    if (response?.ok) return
    await new Promise((resolve) => setTimeout(resolve, PAUSE_MS))
  }
}
