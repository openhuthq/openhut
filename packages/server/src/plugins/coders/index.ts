import * as z from 'zod'
import type { AskKindName } from '@openhut/common/asks/ask.ts'
import type { Coder } from '@openhut/common/bots/bot.ts'
import { defineAsk, definePlugin, type AskKind } from '../../core/plugin.ts'
import { botService } from '../../server/bots/bot-service.ts'
import { db } from '../../server/platform/db.ts'
import { log } from '../../server/platform/events.ts'
import { HttpError, messageOf } from '../../server/platform/http-error.ts'
import { orgScope } from '../../server/platform/org-scope.ts'
import { adapters, nameOf } from './adapters.ts'
import { runs } from './run.ts'

const TURN_ON: Record<Coder, AskKindName> = { claude: 'use_claude_code', codex: 'use_codex', gemini: 'use_gemini' }
export const askOf = (coder: Coder): AskKindName => TURN_ON[coder]

const turnOn = (coder: Coder): AskKind => defineAsk({
  input: z.object({}),
  title: () => `Turn on ${nameOf(coder)}`,
  run: async ({ actor, ask: { agentId: botId } }) => {
    if (!adapters[coder].connected()) throw new HttpError(409, `Connect your ${adapters[coder].plan} in Settings › AI Providers first.`)
    const { coders } = await db.selectFrom('agent').select('coders').where('id', '=', botId).executeTakeFirstOrThrow()
    await botService.update({ actor, id: botId, patch: { coders: [...coders as Coder[], coder] } })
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
  asks: { use_claude_code: turnOn('claude'), use_codex: turnOn('codex'), use_gemini: turnOn('gemini') },
  bot: (ctx) => {
    const on = ctx.agent.coders as Coder[]
    const lines = (Object.keys(adapters) as Coder[]).map((coder) => lineFor({ coder, on: on.includes(coder), preferred: on[0] === coder && on.length > 1 }))
    const secrets = Object.assign({}, ...on.filter((coder) => adapters[coder]).map((coder) => adapters[coder].env(ctx))) as Record<string, string>
    return { instructions: lines.filter(Boolean).join('\n'), secrets }
  },
})
