import { agentService } from '../../server/agents/agent-service.ts'
import { db } from '../../server/platform/db.ts'
import { roster } from '../../server/team/people.ts'
import { threadService } from '../../server/threads/thread-service.ts'

export async function teammate({ from, name, asker }: { from: string; name: string; asker?: string }): Promise<{ id: string; name: string } | string> {
  const rows = await db.selectFrom('agent').select(['id', 'name', 'shared', 'owner_id']).execute()
  const team = rows.filter((row) => row.id !== from)
  const helper = team.find((row) => row.name.toLowerCase() === name.replace(/^@/, '').trim().toLowerCase())
  if (!helper) return `There's no agent named ${name} on your team. Pick one of: ${team.filter((row) => row.shared).map((row) => row.name).join(', ')}.`
  if (!await reachable({ asker, helper })) return `Don't delegate to ${helper.name}: the person you're talking to can't use it. Tell them ${(await db.selectFrom(roster()).select('email').where('id', '=', helper.owner_id).executeTakeFirst())?.email ?? 'its owner'} owns it and can share it with them.`
  return { id: helper.id, name: helper.name }
}

export async function listAgents({ me, origin }: { me: { id: string }; origin: unknown }): Promise<string> {
  const rows = await db.selectFrom('agent').select(['id', 'name', 'summary', 'instructions', 'shared']).where('id', '!=', me.id).orderBy('name').execute()
  const visible = await visibleTo((await threadService.turnOf({ agentId: me.id, origin }))?.asker)
  const team = rows.filter((row) => visible ? visible.has(row.id) : row.shared)
  if (!team.length) return 'No other agents the person you\'re talking to can use.'
  const routines = await db.selectFrom('routine').select(['id', 'agent_id', 'name', 'cron', 'at', 'plan']).where('agent_id', 'in', team.map((row) => row.id)).execute()
  return JSON.stringify(team.map(({ id, name, summary, instructions, shared }) => ({ name, job: summary, place: shared ? 'shared' : 'personal', instructions, routines: routines.filter((each) => each.agent_id === id).map(({ id, name, cron, at, plan }) => ({ id, name, when: cron ?? at, plan })) })), null, 2)
}

async function reachable({ asker, helper }: { asker?: string; helper: { id: string; shared: boolean } }): Promise<boolean> {
  const visible = await visibleTo(asker)
  return visible ? visible.has(helper.id) : helper.shared
}

// The agents the asker may use, or undefined when no person is asking (a routine or webhook turn): then only shared ones.
async function visibleTo(asker?: string): Promise<Set<string> | undefined> {
  const person = asker && await db.selectFrom(roster()).select(['id', 'email', 'role']).where('id', '=', asker).where('removed_at', 'is', null).executeTakeFirst()
  return person ? agentService.visibleIds({ actor: person }) : undefined
}
