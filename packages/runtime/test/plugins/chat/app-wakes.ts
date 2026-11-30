import { agentService } from '../../../src/server/agents/agent-service.ts'
import { inbox } from '../../../src/server/inbox/inbox.ts'
import { db } from '../../../src/server/platform/db.ts'
import { threadService } from '../../../src/server/threads/thread-service.ts'

const HERMES = new Set(['slack', 'telegram', 'whatsapp'])

export function appWakes({ reply = async () => '' }: { reply?: (input: { agentId: string; text: string }) => Promise<string> } = {}) {
  const told: { agentId: string; threadId?: string; text: string; metadata?: Record<string, unknown> }[] = []
  const real = inbox.receive
  threadService.answer = async () => ({ text: '', saved: false })
  inbox.receive = async (input) => {
    const threadId = await real(input).catch(() => typeof input.where === 'string' ? input.where : '')
    if (typeof input.where !== 'string' && HERMES.has(input.where.platform)) return threadId
    for (const each of input.said) {
      told.push({ agentId: input.agentId, threadId, text: each.text, metadata: { ...each.meta, author: each.author } })
      await reply({ agentId: input.agentId, text: each.text })
    }
    return threadId
  }
  return {
    told,
    deliver: (_agentId: string) => undefined,
    settled: async () => {
      for (;;) {
        const ids = (await db.selectFrom('agent').select('id').execute()).map((row) => row.id)
        if (!ids.some((id) => agentService.restartPending(id))) return
        await new Promise((resolve) => setTimeout(resolve, 200))
      }
    },
  }
}

