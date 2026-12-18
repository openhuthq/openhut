import { definePlugin } from '../../core/plugin.ts'
import { AGENT_API_PORT } from '../../agentd/network/ports.ts'
import { chat as hub } from './flush.ts'
import { threadController } from '../../server/threads/thread-controller.ts'
import { threadService } from '../../server/threads/thread-service.ts'
import { createTables } from './tables.ts'
import { createIdentityTable, identityController } from '../../server/reply/identity.ts'
import { team } from './team.ts'
import { orgScope } from '../../server/platform/org-scope.ts'
import { chatFiles } from '../../server/threads/chat-files.ts'
import { log } from '../../server/platform/events.ts'
import { messageOf } from '../../server/platform/http-error.ts'

export const chat = definePlugin({
  name: 'chat',
  migrate: async (db) => { await createTables(db); await createIdentityTable(db) },
  routes: () => ({ '/api/threads': threadController, '/api/chat-identities': identityController }),
  afterTurn: async ({ agentId, threadId }) => {
    const asked = (await threadService.unanswered({ threadId, agentId })).flatMap((each) => { const answer = (each.message.metadata as { answer?: unknown } | undefined)?.answer; return answer ? [answer] : [] })
    return asked.length ? { type: 'data-asked', data: asked } : undefined
  },
  agent: ({ agent, channelKey }) => ({
    instructions: team.prompt(agent.id),
    secrets: {
      API_SERVER_KEY: channelKey,
      API_SERVER_HOST: '0.0.0.0', API_SERVER_PORT: String(AGENT_API_PORT),
    },
  }),
  start: () => {
    team.start()
    void orgScope.each(() => threadService.recover()).finally(() => hub.start())
    void orgScope.each(() => chatFiles.moveBodies()).catch((err: unknown) => log.warn({ event: 'thread.files_not_moved', error: messageOf(err) }))
  },
})
