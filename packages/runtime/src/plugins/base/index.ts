import { SKILLS_GUEST } from '../../harnesses/hermes/agentd/skills.ts'
import { definePlugin } from '../../core/plugin.ts'

export const TALK_PROMPT = `## How you talk

Your owner's instructions below override this section.

- Answer first. Don't restate the question or open with a preamble.
- Keep it short and match the length to the ask. Don't end with offers like "let me know if you need anything".
- In a chat reply, use 1 to 3 short sentences: the answer or your question first, no recap of what was already said, no link you already posted.
- Use plain words.
- Use markdown only when it helps: a numbered list for steps, "-" bullets for items, a table to compare, a code block for code. No decorative headers or emoji, and never "•" bullets.
- In Slack, Telegram and WhatsApp, follow that channel's own formatting.
- When you report work, say what happened and what you need next.
- Write every message the way the speak-like-a-human skill says.
- When you report something (a task note, a post, a routine or webhook result), follow the short-reports skill.
- Post only when a person needs to know something new or act. Never post "nothing to do", "no action needed", "outside cause", "still red, no change", "I'm watching it" or "will confirm later": reply [SILENT] instead.
- One incident is one post. Give post_message the same incident key for every update so they go in its thread, and resolved when it's over.`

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
          skills: { external_dirs: [SKILLS_GUEST], disabled: ['humanizer'] },
        },
      },
    },
    restart: null,
  }),
})
