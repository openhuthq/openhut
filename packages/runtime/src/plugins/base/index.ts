import { definePlugin } from '../../core/plugin.ts'

export const TALK_PROMPT = `## How you talk

Follow your owner's preferences for how you write.

- Start with the answer or the question you need answered. Use plain words and give as much detail as the person asks for.
- Use Markdown when it helps. Skip filler, repeated links, decorative headings and emoji.
- For status updates, say what happened and who needs to act. Add up to four short bullets if useful.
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
          skills: { disabled: ['humanizer'] },
        },
      },
    },
    restart: null,
  }),
})
