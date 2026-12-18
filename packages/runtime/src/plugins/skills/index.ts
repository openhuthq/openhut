import * as z from 'zod'
import { definePlugin, defineTool } from '../../core/plugin.ts'
import { LEARNED_LIMIT, skillService } from '../../server/agents/skill-service.ts'

export const skills = definePlugin({
  name: 'skills',
  skill: {
    description: 'Save a skill only when the person explicitly asks you to keep a way of working, update one, or delete one.',
    guide: `Your saved skills are listed in your instructions. Save one only when the person explicitly asks you to keep a way of working ("from now on", "always do it like this", "save this as a skill"); never for one task, one bug or one day's work. When it overlaps one you have, update that one instead (read it with read_skill, then save the whole file under its path). A skill is one Markdown file: front matter with name and description, then the steps. You can keep at most ${LEARNED_LIMIT}; delete ones that no longer hold with delete_skill.`,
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
    delete_skill: defineTool({
      description: 'Delete one of your saved skills by its path.',
      input: { path: z.string().min(1).max(200).describe('The skill\'s path, as listed in your instructions.') },
      run: async ({ path }, { agent }) => {
        await skillService.forget({ agentId: agent.id, path })
        return `Deleted your skill ${path}.`
      },
    }),
  },
})
