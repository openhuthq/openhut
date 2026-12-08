import { definePlugin } from '../../core/plugin.ts'
import { config } from '../../server/platform/config.ts'
import { AGENT_API_PORT, AGENT_API_PORT_BASE } from '../../agentd/network/ports.ts'
import { chat as hub } from '../../server/chat/index.ts'
import { threadController } from '../../server/threads/thread-controller.ts'
import { threadService } from '../../server/threads/thread-service.ts'
import { createTables } from './tables.ts'
import { createIdentityTable, identityController } from '../../server/reply/identity.ts'
import { team } from './team.ts'
import { teamActivity } from './activity.ts'
import { orgScope } from '../../server/platform/org-scope.ts'

export const chat = definePlugin({
  name: 'chat',
  skill: { description: 'See what the other agents on your team did lately, before you repeat their work or answer for them.' },
  migrate: async (db) => { await createTables(db); await createIdentityTable(db) },
  routes: () => ({ '/api/threads': threadController, '/api/chat-identities': identityController }),
  tools: { team_activity: teamActivity },
  afterTurn: async ({ agentId, threadId }) => {
    const asked = (await threadService.unanswered({ threadId, agentId })).flatMap((each) => { const answer = (each.message.metadata as { answer?: unknown } | undefined)?.answer; return answer ? [answer] : [] })
    return asked.length ? { type: 'data-asked', data: asked } : undefined
  },
  agent: ({ agent, channelKey }) => ({
    instructions: team.prompt(agent.id),
    native: {
      hermes: {
        config: { platform_toolsets: { api_server: ['hermes-api-server', 'openhut', 'openhut-local'] } },
        env: {
          API_SERVER_KEY: channelKey,
          ...(config.agentHostNet ? { API_SERVER_HOST: '127.0.0.1', API_SERVER_PORT: String(AGENT_API_PORT_BASE + agent.net) } : { API_SERVER_HOST: '0.0.0.0', API_SERVER_PORT: String(AGENT_API_PORT) }),
        },
      },
    },
  }),
  start: () => {
    team.start()
    void orgScope.each(() => threadService.recover()).finally(() => hub.start())
  },
})
