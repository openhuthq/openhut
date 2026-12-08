import * as z from 'zod'
import { definePlugin, defineTool } from '../../core/plugin.ts'
import { skillService } from '../../server/agents/skill-service.ts'

export const skills = definePlugin({
  name: 'skills',
  skill: {
    description: 'Save a skill you learned (a how-to you will reuse) so your owner can read and edit it, and you can read it back with read_skill on any computer.',
    guide: 'A skill is one Markdown file: front matter with name and description, then the steps. Save the whole file each time. Read your saved skills with read_skill and their name or path.',
  },
  tools: {
    save_skill: defineTool({
      description: 'Save one of your own skills, new or changed. path is its folder, like research/arxiv; body is the whole SKILL.md.',
      input: {
        path: z.string().min(1).max(200).describe('The skill\'s folder: one to three names, like late-invoices or research/arxiv.'),
        body: z.string().min(1).max(100_000).describe('The whole SKILL.md: front matter with name and description, then the steps.'),
      },
      run: async ({ path, body }, { agent }) => `Saved your skill ${await skillService.learn({ agentId: agent.id, path, body })}.`,
    }),
  },
})
