import { soulOf } from '@openhut/common/agents/soul.ts'
import { definePlugin } from '../../core/plugin.ts'

export const HOUSE_RULES = `## House rules

- For status updates, say what happened and who needs to act. Add up to four short bullets if useful.
- When you write something for the person to send or post elsewhere (a Slack message, an email, a post), put exactly that text in a \`\`\`message block so they can copy it. Keep your own words outside the block.
- When a routine or webhook run has nothing new for anyone, reply [SILENT].`

export const base = definePlugin({
  name: 'base',
  agent: ({ agent }) => ({
    instructions: `${soulOf(agent.soul)}\n\n${HOUSE_RULES}`,
  }),
})
