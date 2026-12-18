import * as z from 'zod'
import type { Coder } from '@openhut/common/agents/agent.ts'
import { defineAsk, definePlugin, type AskKind } from '../../core/plugin.ts'
import { agentService } from '../../server/agents/agent-service.ts'
import { db } from '../../server/platform/db.ts'
import { log } from '../../server/platform/events.ts'
import { HttpError, messageOf } from '../../server/platform/http-error.ts'
import { orgScope } from '../../server/platform/org-scope.ts'
import { adapters, nameOf } from './adapters.ts'
import { runs } from './run.ts'

export const askOf = (coder: Coder): string => `use_${nameOf(coder).toLowerCase().replace(/\W+/g, '_')}`

const turnOn = (coder: Coder): AskKind => defineAsk({
  input: z.object({}),
  title: () => `Turn on ${nameOf(coder)}`,
  run: async ({ actor, ask: { agentId } }) => {
    if (!adapters[coder].connected()) throw new HttpError(409, `Connect your ${adapters[coder].plan} in Settings › Models first.`)
    const { coders } = await db.selectFrom('agent').select('coders').where('id', '=', agentId).executeTakeFirstOrThrow()
    await agentService.update({ actor, id: agentId, patch: { coders: [...coders as Coder[], coder] } })
    return `${nameOf(coder)} is on. Hand it work with delegate; read openhut-delegate first.`
  },
})

function lineFor({ coder, on, preferred }: { coder: Coder; on: boolean; preferred: boolean }): string {
  const { does, tip } = adapters[coder]
  if (!on) return adapters[coder].connected() ? `${nameOf(coder)} is off for you. When a task needs ${does}, delegate to "${coder}" anyway: OpenHut asks your owner to turn it on.` : ''
  return `${nameOf(coder)}${preferred ? ' (your preferred one for code)' : ''}: hand it ${does} with delegate, to "${coder}". Read openhut-delegate first.${tip ? ` ${tip}` : ''}`
}

export const coders = definePlugin({
  name: 'coders',
  start: () => void orgScope.each(() => runs.boot()).catch((err: unknown) => log.warn({ event: 'coder.boot_failed', error: messageOf(err) })),
  asks: Object.fromEntries((Object.keys(adapters) as Coder[]).map((coder) => [askOf(coder), turnOn(coder)])),
  agent: (ctx) => {
    const on = ctx.agent.coders as Coder[]
    const lines = (Object.keys(adapters) as Coder[]).map((coder) => lineFor({ coder, on: on.includes(coder), preferred: on[0] === coder && on.length > 1 }))
    const secrets = Object.assign({}, ...on.filter((coder) => adapters[coder]).map((coder) => adapters[coder].env(ctx))) as Record<string, string>
    return { instructions: lines.filter(Boolean).join('\n'), secrets }
  },
})
