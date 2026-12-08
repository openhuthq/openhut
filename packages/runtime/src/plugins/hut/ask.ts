import * as z from 'zod'
import { EGGHEAD } from '@openhut/common/agents/profiles.ts'
import { defineTool, TargetAgent } from '../../core/plugin.ts'
import { agentService } from '../../server/agents/agent-service.ts'
import { inbox } from '../../server/inbox/inbox.ts'
import { db } from '../../server/platform/db.ts'
import { HttpError } from '../../server/platform/http-error.ts'
import { roster } from '../../server/team/people.ts'
import { APP_ORIGIN, threadService, titleOf } from '../../server/threads/thread-service.ts'

export const askAgent = defineTool({
  description: 'Only for the team\'s main agent (Hut). Ask another agent on your team a question in the background, as the person you\'re talking to. Its answer comes back to you as a new message in this thread; answer the person then.',
  input: {
    agent: TargetAgent,
    question: z.string().min(1).max(4000).describe('The whole question, with the facts the agent needs: it can\'t see this thread.'),
  },
  run: ({ agent, question }, { agent: me }) => ask({ from: me.id, name: agent, question }),
})

export async function ask({ from, name, question }: { from: string; name: string; question: string }): Promise<string> {
  const rows = await db.selectFrom('agent').select(['id', 'name', 'shared', 'profile', 'owner_id']).execute()
  const me = rows.find((row) => row.id === from)
  if (me?.profile !== EGGHEAD.profile) throw new HttpError(403, 'Only Hut, the team\'s main agent, can ask other agents. Tag the agent to hand the work over instead.')
  const turn = threadService.turnOf(from)
  if (!turn) throw new HttpError(409, 'Ask from inside a conversation, while you\'re answering someone.')
  const team = rows.filter((row) => row.id !== from)
  const helper = team.find((row) => row.name.toLowerCase() === name.replace(/^@/, '').trim().toLowerCase())
  if (!helper) throw new HttpError(404, `There's no agent named ${name} on your team. Pick one of: ${team.filter((row) => row.shared).map((row) => row.name).join(', ')}.`)
  if (!await reachable({ asker: turn.asker, helper })) return `Don't ask ${helper.name}: the person you're talking to can't use it. Tell them ${(await db.selectFrom(roster()).select('email').where('id', '=', helper.owner_id).executeTakeFirst())?.email ?? 'its owner'} owns it and can share it with them.`
  const ref = `${turn.threadId}:${Date.now()}`
  const threadId = await threadService.open({ agentId: helper.id, key: `asked:${ref}`, title: titleOf({ text: question, names: [] }), origin: APP_ORIGIN })
  await inbox.receive({ agentId: helper.id, where: threadId, said: [{ ref, at: new Date(), author: me.name, text: question, meta: { asked: { agentId: from, threadId: turn.threadId } } }] })
  return `Asked ${helper.name}. Its answer will come to you as a new message here. Until then reply only [SILENT].`
}

export const listAgents = defineTool({
  description: 'Every agent the person you\'re talking to can use, besides you, with its job, whether it\'s shared or personal, its whole instructions and its routines. Your team list names shared agents only: read this before you say an agent doesn\'t exist, or to compare or consolidate agents or split one: create_agent, update_agent, move_routine, delete_agent.',
  input: {},
  run: async (_, { agent: me }) => {
    const rows = await db.selectFrom('agent').select(['id', 'name', 'summary', 'instructions', 'shared']).where('id', '!=', me.id).orderBy('name').execute()
    const visible = await visibleTo(threadService.turnOf(me.id)?.asker)
    const team = rows.filter((row) => visible ? visible.has(row.id) : row.shared)
    if (!team.length) return 'No other agents the person you\'re talking to can use.'
    const routines = await db.selectFrom('routine').select(['id', 'agent_id', 'name', 'cron', 'at', 'plan']).where('agent_id', 'in', team.map((row) => row.id)).execute()
    return JSON.stringify(team.map(({ id, name, summary, instructions, shared }) => ({ name, job: summary, place: shared ? 'shared' : 'personal', instructions, routines: routines.filter((each) => each.agent_id === id).map(({ id, name, cron, at, plan }) => ({ id, name, when: cron ?? at, plan })) })), null, 2)
  },
})

async function reachable({ asker, helper }: { asker?: string; helper: { id: string; shared: boolean } }): Promise<boolean> {
  const visible = await visibleTo(asker)
  return visible ? visible.has(helper.id) : helper.shared
}

// The agents the asker may use, or undefined when no person is asking (a routine or webhook turn): then only shared ones.
async function visibleTo(asker?: string): Promise<Set<string> | undefined> {
  const person = asker && await db.selectFrom(roster()).select(['id', 'email', 'role']).where('id', '=', asker).where('removed_at', 'is', null).executeTakeFirst()
  return person ? agentService.visibleIds({ actor: person }) : undefined
}
