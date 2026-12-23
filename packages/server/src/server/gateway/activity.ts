import { setTimeout as sleep } from 'node:timers/promises'
import { log } from '../platform/events.ts'

const open = new Map<string, number>()
const lastSeen = new Map<string, number>()

export const activity = {
  count(botId: string): number {
    return open.get(botId) ?? 0
  },

  started(botId: string): void {
    open.set(botId, activity.count(botId) + 1)
    lastSeen.set(botId, Date.now())
  },

  ended(botId: string): void {
    open.set(botId, Math.max(0, activity.count(botId) - 1))
    lastSeen.set(botId, Date.now())
  },

  // Any bot with a gateway call open, or one that ended less than `ms` ago.
  recent(ms: number): boolean {
    return [...open.values()].some((count) => count > 0) || [...lastSeen.values()].some((at) => Date.now() - at < ms)
  },

  async quiet({ botId, ms, most = 600_000 }: { botId: string; ms: number; most?: number }): Promise<void> {
    const until = Date.now() + most
    const busy = () => activity.count(botId) > 0 || Date.now() - (lastSeen.get(botId) ?? 0) < ms
    while (Date.now() < until && busy()) await sleep(1000)
    if (busy()) log.warn({ event: 'agent.quiet_wait_ended', agent: botId, ms: most })
  },
}
