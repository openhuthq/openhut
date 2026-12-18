import type { AgentUsage, Usage } from '@openhut/common/usage.ts'
import { modelUsage } from '../../loop/usage.ts'
import { db } from '../platform/db.ts'
import { log } from '../platform/events.ts'
import { messageOf } from '../platform/http-error.ts'
import { hosted } from './hosted.ts'

export const usageService = {
  async report(visible: Set<string>): Promise<Usage> {
    const rows = !visible.size ? [] : await db.selectFrom('agent').select(['id', 'name', 'compute_billed', 'compute_usd', 'compute_seconds'])
      .where('id', 'in', [...visible]).orderBy('compute_usd', 'desc').orderBy('name').execute()
    const found = await modelUsage(visible).catch((err: unknown) => {
      log.warn({ event: 'usage.tokens_unavailable', error: messageOf(err) })
      return null
    })
    const agents: AgentUsage[] = rows.map(({ id, name, compute_billed, compute_usd, compute_seconds }) => {
      const { cost = 0, ...tokens } = found?.get(id) ?? { input: 0, output: 0, cached: 0, total: 0 }
      return { id, name, used: Number(compute_billed), lifetime: Number(compute_usd.toFixed(6)), runtimeSeconds: compute_seconds, tokens: found ? tokens : null, aiCost: found ? cost : null }
    })
    return { object: 'usage', agents, credits: await (await hosted())?.credits.summary(agents.reduce((sum, agent) => sum + agent.used, 0)) ?? null }
  },
}
