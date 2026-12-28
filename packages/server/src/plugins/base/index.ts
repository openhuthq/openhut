import { soulOf } from '@openhut/common/bots/soul.ts'
import { definePlugin } from '../../core/plugin.ts'

export const HOUSE_RULES = `## House rules

- Tell people a result the way you would in a chat: one to three sentences, starting with what they need to do. Offer the details, don't paste them.
- When you write something for the person to send or post elsewhere (a Slack message, an email, a post), put exactly that text in a \`\`\`message block so they can copy it. Keep your own words outside the block.
- When a routine or webhook run has nothing new for anyone, reply [SILENT].`

export const base = definePlugin({
  name: 'base',
  bot: ({ agent: bot }) => ({
    instructions: `${soulOf(bot.soul)}\n\n${HOUSE_RULES}`,
  }),
})
