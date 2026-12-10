import * as z from 'zod'
import { MEMORY_LIMIT } from '@openhut/common/agents/memory.ts'
import { definePlugin, defineTool } from '../../core/plugin.ts'
import { memoryService } from '../../server/agents/memory-service.ts'

export const memory = definePlugin({
  name: 'memory',
  skill: {
    description: 'Remember lasting facts about your team, the people you work with and how they like things, across every chat.',
    guide: `Your memory is one short list, shown at the start of every chat. Save a line when you learn something that will still matter next week: a preference, a rule, who does what. Don't save today's task, things you can look up again, or how-tos (those are skills). Keep each line one plain sentence. It holds ${MEMORY_LIMIT} characters: when it is full, replace or remove a line first. Your owner can read and edit it in the app.`,
  },
  agent: () => ({ instructions: 'When someone corrects you or says how they like things, save it before you answer: a lasting fact or preference with save_memory, a how-to you will repeat with save_skill. Read openhut-memory and openhut-skills to use them.' }),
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
