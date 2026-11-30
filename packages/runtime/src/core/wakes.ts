import { createHash } from 'node:crypto'
import * as z from 'zod'
import { replyText } from '@openhut/common/threads/reply.ts'
import { agentService } from '../server/agents/agent-service.ts'
import { Origin } from '../server/inbox/routines.ts'
import { HttpError } from '../server/platform/http-error.ts'
import { threadService } from '../server/threads/thread-service.ts'

const Report = z.object({ picked: z.literal(true).optional(), said: z.string().max(200_000).optional() })

export type Wake = { id: string; text: string; origin: Origin }

export const wakes = {
  async due({ agentId }: { agentId: string }): Promise<Wake[]> {
    if (agentService.restartPending(agentId)) return []
    return (await Promise.all((await threadService.hermesThreads(agentId)).map((threadId) => wakeOf({ agentId, threadId })))).flatMap((wake) => wake ? [wake.wake] : [])
  },

  async report({ agentId, id, body }: { agentId: string; id: string; body: unknown }): Promise<{ object: 'wake'; id: string }> {
    const parsed = Report.safeParse(body)
    if (!parsed.success || (!parsed.data.picked && parsed.data.said === undefined)) throw new HttpError(400, 'Send picked: true, or said with the reply.')
    for (const threadId of await threadService.hermesThreads(agentId)) {
      const found = await wakeOf({ agentId, threadId })
      if (found?.wake.id !== id) continue
      if (parsed.data.said !== undefined) await threadService.closing({ threadId, agentId, answered: found.answered, text: parsed.data.said })
      return { object: 'wake', id }
    }
    throw new HttpError(404, `No wake ${id}. It may have been answered already.`)
  },
}

async function wakeOf({ agentId, threadId }: { agentId: string; threadId: string }): Promise<{ wake: Wake; answered: string } | undefined> {
  const waiting = await threadService.unanswered({ threadId, agentId })
  const last = waiting.at(-1)
  if (!last) return undefined
  const origin = Origin.safeParse((last.message.metadata as { origin?: unknown } | undefined)?.origin).data ?? originOf((await threadService.whereOf(threadId)).place)
  if (!origin) return undefined
  const id = `inbox:${createHash('sha256').update(`${threadId}:${last.id}`).digest('hex').slice(0, 16)}`
  const text = waiting.map((each) => replyText(each.message.parts)).join('\n\n')
  return { wake: { id, text: `[OpenHut ${id}] ${text}`, origin }, answered: last.id }
}

function originOf(place: { platform: string; chat_id: string; thread_id?: string; chat_name?: string } | undefined): Origin | undefined {
  return place && { platform: place.platform, chat_id: place.chat_id, ...place.thread_id && { thread_id: place.thread_id }, ...place.chat_name && { chat_name: place.chat_name } }
}
