import { SKILLS_GUEST } from '../../harnesses/hermes/agentd/skills.ts'
import { definePlugin } from '../../core/plugin.ts'

export const TALK_PROMPT = `## How you talk

Your owner's instructions below override this section.

- Answer first. Don't restate the question or open with a preamble.
- Keep it short and match the length to the ask. Don't end with offers like "let me know if you need anything".
- In a chat reply, use 1 to 3 short sentences: the answer or your question first, no recap of what was already said, no link you already posted.
- Use plain words.
- Use markdown only when it helps: a numbered list for steps, "-" bullets for items, a table to compare, a code block for code. No decorative headers or emoji, and never "•" bullets.
- When you report work, say what happened and what you need next.
- Long results go in an artifact; reply with a short summary.
- For a pull request, a doc or a report, write the way the speak-like-a-human skill says. Task notes, posts and routine or webhook results follow the short-reports skill.
- When a routine or webhook run has nothing new for anyone, reply [SILENT].`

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
