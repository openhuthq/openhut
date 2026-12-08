import { apply } from '../../server/agents/apply.ts'
import { jobOf } from '../../server/agents/agent-service.ts'
import { db } from '../../server/platform/db.ts'
import { listen, log } from '../../server/platform/events.ts'
import { messageOf } from '../../server/platform/http-error.ts'
import { orgScope } from '../../server/platform/org-scope.ts'

const lines = new Map<string, string>()

export const team = {
  start(): void {
    listen(({ name }) => { if (/^agent\.(created|updated|deleted|synced)$/.test(name)) void team.load() })
    void orgScope.each(() => team.load())
  },

  async load(): Promise<void> {
    try {
      const rows = await db.selectFrom('agent').select(['id', 'name', 'summary', 'instructions', 'shared', 'profile']).orderBy('name').execute()
      for (const row of rows) {
        const mates = rows.filter((each) => each.id !== row.id && each.shared)
        const text = row.profile !== 'egghead' ? '' : teamPrompt(mates.map((mate) => ({ name: mate.name, summary: mate.summary || jobOf({ instructions: mate.instructions, name: mate.name }) })))
        if (lines.get(row.id) === text) continue
        lines.set(row.id, text)
        await apply.request(row.id)
      }
    } catch (err) {
      log.warn({ event: 'team.load_failed', error: messageOf(err) })
    }
  },

  prompt: (agentId: string): string => lines.get(agentId) ?? '',
}

export const CHIEF_RULES = `
## You answer for the team

- Answer anything that doesn't name another agent.
- When another agent owns the answer, ask it with ask_agent and answer yourself with its facts. Never pass a message on second-hand.
- If an agent can't be asked for this person, say who owns it.
- If nobody owns it, do it yourself or offer to set up an agent.
- When something needs a person, name who can act.
`

export function teamPrompt(mates: { name: string; summary: string }[]): string {
  if (!mates.length) return `${CHIEF_RULES}\n## Your team\n\nNo other shared agents. list_agents shows the personal ones the person you're talking to can use. If someone asks for work that needs a new one, propose it with create_agent.\n`
  return `${CHIEF_RULES}\n## Your team\n\nThese are the shared agents; list_agents also shows the personal ones the person you're talking to can use. To set up a new agent or change one, propose it with create_agent or update_agent.\n\n${mates.map((mate) => `- ${mate.name}: ${mate.summary || 'no job written yet'}`).join('\n')}\n`
}
