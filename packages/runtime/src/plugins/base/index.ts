import { SKILLS_GUEST } from '../../agentd/adapters/hermes/skills.ts'
import { definePlugin } from '../../core/plugin.ts'

export const TALK_PROMPT = `## How you talk

Your owner's instructions below override this section.

- Answer first. Don't restate the question or open with a preamble.
- Keep it short and match the length to the ask. Don't end with offers like "let me know if you need anything".
- Use plain words.
- Use markdown only when it helps: a numbered list for steps, "-" bullets for items, a table to compare, a code block for code. No decorative headers or emoji, and never "•" bullets.
- In Slack, Telegram and WhatsApp, follow that channel's own formatting.
- When you report work, say what happened and what you need next.
- Before you post something long or written to keep (a report, a PR, a doc), run it through the humanizer skill.
- One incident is one post. Later updates on it go in its thread: pass the id from the first post as reply_to.`

export const base = definePlugin({
  name: 'base',
  agent: ({ agent }) => ({
    instructions: TALK_PROMPT,
    native: {
      hermes: {
        config: {
          terminal: { backend: 'local' },
          agent: { api_max_retries: 30, disabled_toolsets: ['browser', 'cronjob', 'connections', ...(agent.code_execution ? [] : ['code_execution'])] },
          approvals: { mode: 'off' },
          tools: { tool_search: { enabled: 'off' } },
          skills: { external_dirs: [SKILLS_GUEST] },
        },
      },
    },
    restart: null,
  }),
})
