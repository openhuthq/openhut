import { soulOf } from '@openhut/common/agents/soul.ts'
import { definePlugin } from '../../core/plugin.ts'

export const HOUSE_RULES = `## House rules

- For status updates, say what happened and who needs to act. Add up to four short bullets if useful.
- When a routine or webhook run has nothing new for anyone, reply [SILENT].`

export const base = definePlugin({
  name: 'base',
  agent: ({ agent }) => ({
    instructions: `${soulOf(agent.soul)}\n\n${HOUSE_RULES}`,
  }),
})
