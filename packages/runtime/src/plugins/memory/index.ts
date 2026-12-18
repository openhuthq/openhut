import * as z from 'zod'
import { MEMORY_LIMIT } from '@openhut/common/agents/memory.ts'
import { definePlugin, defineTool } from '../../core/plugin.ts'
import { memoryService } from '../../server/agents/memory-service.ts'

export const memory = definePlugin({
  name: 'memory',
  skill: {
    description: 'Remember lasting facts about your team, the people you work with and how they like things, across every chat.',
    guide: `Your memory is one short list, shown at the start of every chat. Save a line when you learn something that will still matter next week: a preference, a rule, who does what. Don't save today's task, its progress, another agent's work, things you can look up again, or how-tos (those are skills). Keep each line one plain sentence, and replace or merge a line rather than add a near-duplicate. It holds ${MEMORY_LIMIT} characters: when it is nearly full, merge or remove lines first. Your owner can read and edit it in the app.`,
  },
  agent: () => ({ instructions: 'When someone states a lasting preference or rule ("always", "never", "from now on"), save it with save_memory before you answer. Not every correction, and never one-off task details. Save a skill with save_skill only when they explicitly ask you to keep a way of working. Read openhut-memory and openhut-skills to use them.' }),
  tools: {
    save_memory: defineTool({
      description: 'Add a line to your memory, replace one, or remove one. Answers with your whole memory after the change.',
      input: {
        action: z.enum(['add', 'replace', 'remove']),
        text: z.string().max(MEMORY_LIMIT).optional().describe('The line to add, or the new line for replace. One plain sentence.'),
        old_text: z.string().max(MEMORY_LIMIT).optional().describe('For replace and remove: a short piece of the line to change, enough to find it.'),
      },
      run: async ({ action, text, old_text: oldText }, { agent }) => memoryService.change({ agentId: agent.id, change: { action, text, oldText } }),
    }),
  },
})
