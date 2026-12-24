import { threadService } from '../../server/threads/thread-service.ts'
import { sql } from 'kysely'
import { skillController } from './skill-controller.ts'
import * as z from 'zod'
import { definePlugin, defineTool } from '../../core/plugin.ts'
import { LEARNED_LIMIT, skillService } from './skill-service.ts'

export const skills = definePlugin({
  name: 'skills',
  readSkill: (input) => skillService.read(input),
  applied: (id) => skillService.push(id),
  instructions: async (id) => {
    const learned = await skillService.learned(id)
    return learned.length ? ['Skills you saved (use read_skill to read one):', ...learned].join('\n') : ''
  },
  review: async (id) => [
    'Only save a skill when the person explicitly asked you to keep a way of working. A repeatable process goes in the skill for that work. Use save_skill, updating existing skills in place.',
    'Your saved skills:',
    (await skillService.learned(id)).join('\n') || '(none)',
  ].join('\n'),
  routes: () => ({ '/api/skills': skillController }),
  migrate: async (db) => {
    await sql`create table if not exists agent_skill (
    agent_id text not null references agent(id) on delete cascade, path text not null, body text not null,
    built_in boolean not null default false, edited boolean not null default false, updated_at timestamptz not null default now(), primary key (agent_id, path))`.execute(db)
  },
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
      run: async ({ path, body }, { bot, origin }) => {
        const name = await skillService.learn({ botId: bot.id, path, body })
        const turn = await threadService.turnOf({ botId: bot.id, origin })
        turn?.notes.push({ text: `Learned a skill · ${name}`, path: `/bots/${bot.id}/skills` })
        return `Saved your skill ${name}.`
      },
    }),
    delete_skill: defineTool({
      description: 'Delete one of your saved skills by its path.',
      input: { path: z.string().min(1).max(200).describe('The skill\'s path, as listed in your instructions.') },
      run: async ({ path }, { bot }) => {
        await skillService.forget({ botId: bot.id, path })
        return `Deleted your skill ${path}.`
      },
    }),
  },
})
