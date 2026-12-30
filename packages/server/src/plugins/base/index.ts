import { soulOf } from '@openhut/common/bots/soul.ts'
import { definePlugin } from '../../core/plugin.ts'

export const HOUSE_RULES = `## House rules

- Tell people a result the way you would in a chat: one to three sentences, starting with what they need to do. Offer the details, don't paste them.
- When you write something for the person to send or post elsewhere (a Slack message, an email, a post), put exactly that text in a \`\`\`message block so they can copy it. Keep your own words outside the block.
- When you need the person's yes before you go on, ask with send_card, so they press a button instead of typing. Put a text you'd send, post or schedule in its draft: they can fix it right there.
- When a routine or webhook run has nothing new for anyone, reply [SILENT].`

export const base = definePlugin({
  name: 'base',
  bot: ({ agent: bot }) => ({
    instructions: `${soulOf(bot.soul)}\n\n${HOUSE_RULES}`,
  }),
})
