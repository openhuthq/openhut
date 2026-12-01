import { apply } from '../../server/agents/apply.ts'
import { jobOf } from '../../server/agents/agent-service.ts'
import { db } from '../../server/platform/db.ts'
import { listen, log } from '../../server/platform/events.ts'
import { messageOf } from '../../server/platform/http-error.ts'
import { HOME } from '../../server/team/home.ts'

const lines = new Map<string, string>()

export const team = {
  start(): void {
    listen(({ name }) => { if (/^agent\.(created|updated|deleted|synced)$/.test(name)) void team.load() })
    void team.load()
  },

  async load(): Promise<void> {
    try {
      const rows = await db.selectFrom('agent').select(['id', 'name', 'summary', 'instructions', 'shared', 'workspace']).orderBy('name').execute()
      for (const row of rows) {
        const mates = rows.filter((each) => each.id !== row.id && each.shared && (each.workspace ?? HOME) === (row.workspace ?? HOME))
        const text = teamPrompt(mates.map((mate) => ({ name: mate.name, summary: mate.summary || jobOf({ instructions: mate.instructions, name: mate.name }) })))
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

export function teamPrompt(mates: { name: string; summary: string }[]): string {
  if (!mates.length) return '\n## Your team\n\nNo other agents yet. If someone asks for work that needs one, propose it with create_agent.\n'
  return `\n## Your team\n\nTag one by name in your reply to pass it work; it answers in the same thread. To set up a new agent or change one, propose it with create_agent or update_agent.\n\n${mates.map((mate) => `- ${mate.name} (@${mate.name}): ${mate.summary || 'no job written yet'}`).join('\n')}\n`
}
