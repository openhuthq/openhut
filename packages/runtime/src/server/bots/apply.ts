import { setTimeout as sleep } from 'node:timers/promises'
import { durable } from '../../core/durable.ts'
import { emit, log } from '../platform/events.ts'
import { HttpError, messageOf } from '../platform/http-error.ts'

const SETTLE_MS = 20_000
const applying = new Set<string>()
const errors = new Map<string, string>()
let settle: (botId: string) => Promise<void> = async () => undefined

const task = durable<{ agentId: string }>('agent-apply', 'latest', async ({ agentId: botId }, { last }) => {
  applying.add(botId)
  try {
    await settle(botId)
  } catch (err) {
    log.warn({ event: 'apply.try_failed', agent: botId, last, error: messageOf(err) })
    if (!last) throw err
    applying.delete(botId)
    errors.set(botId, err instanceof HttpError ? err.message : 'Something went wrong while applying it.')
    emit({ name: 'agent.apply_failed', target: { type: 'agent', id: botId } })
    throw err
  }
  applying.delete(botId)
  errors.delete(botId)
  emit({ name: 'agent.applied', target: { type: 'agent', id: botId } })
})

export const apply = {
  use(run: (botId: string) => Promise<void>): void {
    settle = run
  },

  async request(botId: string): Promise<void> {
    applying.add(botId)
    errors.delete(botId)
    await task.send(botId, { agentId: botId })
    emit({ name: 'agent.applying', target: { type: 'agent', id: botId } })
  },

  state: (botId: string): { applying: boolean; applyError: string | null } => ({ applying: applying.has(botId), applyError: errors.get(botId) ?? null }),

  async settled(botId: string): Promise<void> {
    const until = Date.now() + SETTLE_MS
    while (applying.has(botId) && Date.now() < until) await sleep(200)
  },
}
