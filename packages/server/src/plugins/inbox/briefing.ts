import { sql } from 'kysely'
import * as z from 'zod'
import { defineTool } from '../../core/plugin.ts'
import { botService } from '../../server/bots/bot-service.ts'
import { db } from '../../server/platform/db.ts'
import { listOf } from '../../server/platform/responses.ts'
import { defineController, securityAccess } from '../../server/platform/security-access.ts'
import type { Caller } from '../../server/team/identity.ts'
import { threadService } from '../../server/threads/thread-service.ts'

const instructions = `## Inbox
Report the outcome in Main. If someone must choose, review a PR or unblock work, use send_card once. State the decision, the evidence and your recommendation. A reply never replaces an app approval.
For a significant new finding that needs no action, call brief once with a single factual line, then put the evidence in your Main reply. Skip starts, progress, retries and unchanged checks. Never send both for the same outcome.`

const tool = defineTool({
  description: 'Show a quiet, informational headline in Inbox under Briefing. No action needed.',
  input: { title: z.string().trim().min(3).max(120) },
  async run({ title }, { bot, origin }) {
    const turn = await threadService.turnOf({ botId: bot.id, origin })
    if (!turn || turn.threadId !== bot.id || turn.privateTask) return 'Only a visible reply in Main can be briefed.'
    turn.briefing = title
    return 'Now write the finding in your Main reply.'
  },
})

async function findings(actor: Caller) {
  const visible = await botService.visibleIds({ actor })
  if (!visible.size) return []
  return db.selectFrom('message as m')
    .leftJoin('thread as saved', join => join.onRef('saved.id', '=', 'm.thread_id').on('saved.key', 'like', 'main:%'))
    .innerJoin('agent as a', join => join.on('a.id', '=', sql<string>`coalesce(saved.agent_id, m.thread_id)`))
    .select(['m.id', 'm.thread_id as threadId', 'a.id as agentId', sql<string>`m.body::json #>> '{metadata,briefing}'`.as('title')])
    .where(sql<string>`m.body::json ->> 'role'`, '=', 'assistant')
    .where(sql<string>`m.body::json #>> '{metadata,privateDraft}'`, 'is', null)
    .where(sql<string>`m.body::json #>> '{metadata,silent}'`, 'is', null)
    .where('a.id', 'in', [...visible])
    .where(sql<string>`m.body::json #>> '{metadata,briefing}'`, 'is not', null)
    .where(sql<string>`coalesce(m.body::json #>> '{metadata,personId}', a.owner_id)`, '=', actor.id)
    .where('m.created_at', '>=', new Date(Date.now() - 7 * 86400_000))
    .orderBy('m.created_at', 'desc').limit(3).execute()
}

const controller = defineController(async app => {
  app.get('/', { config: { security: securityAccess.member() } }, async req => listOf({ req, data: await findings(req.actor) }))
})

export const briefing = { instructions, tool, controller, findings }
