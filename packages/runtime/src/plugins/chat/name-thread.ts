import * as z from 'zod'
import { defineTool } from '../../core/plugin.ts'
import { Origin } from '../../server/inbox/routines.ts'
import { HttpError } from '../../server/platform/http-error.ts'
import { threadService } from '../../server/threads/thread-service.ts'

export const nameThread = defineTool({
  description: 'Name the thread you are answering in the OpenHut app, once, after your first reply in a new thread: 2 to 5 words, sentence case, no period, like "SMB churn jump". Rename it later only if its topic clearly changed. A name a person gave stays.',
  input: {
    title: z.string().trim().min(2).max(60).refine((title) => title.split(/\s+/).length <= 5, 'Use 2 to 5 words.').describe('The thread\'s new name, 2 to 5 words.'),
  },
  run: async ({ title }, { agent, origin }) => {
    const parsed = Origin.safeParse(origin).data
    const threadId = parsed && await threadService.threadOfOrigin({ agentId: agent.id, origin: parsed })
    if (!threadId) throw new HttpError(409, 'Only a thread in the OpenHut app can be named this way.')
    await threadService.nameByAgent({ threadId, title: title.replace(/\.$/, '') })
    return `Named the thread "${title}".`
  },
})
