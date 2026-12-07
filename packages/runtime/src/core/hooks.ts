import * as z from 'zod'
import type { GatewayAgent } from '../server/agents/agent-service.ts'
import { HttpError } from '../server/platform/http-error.ts'
import { plugins } from './plugins.ts'

const SlackAction = z.object({ body: z.record(z.string(), z.unknown()), action: z.looseObject({ action_id: z.string().max(255), value: z.string().max(2000).optional() }) })

export async function runSlackAction({ agent, body }: { agent: GatewayAgent; body: unknown }): Promise<{ inject?: { text: string; origin: object } }> {
  const { body: payload, action } = parsed(SlackAction, body)
  const found = plugins().find((plugin) => plugin.slackAction && action.action_id.startsWith(plugin.slackAction.prefix))?.slackAction
  const inject = await found?.run({ agent, body: payload, action })
  return inject ? { inject } : {}
}

function parsed<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> {
  const found = schema.safeParse(body)
  if (!found.success) throw new HttpError(400, `The hook's request doesn't fit: ${z.prettifyError(found.error)}.`)
  return found.data
}
