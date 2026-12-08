import type { Harness } from '../../core/agent.ts'
import { agentd, forgetStates } from '../../server/platform/agentd.ts'
import { chat, stopRun } from './chat.ts'
import { render } from './render.ts'

export const hermes: Harness = {
  id: 'hermes',

  async setup({ ctx, on, browser, running, restart = true }) {
    const files = render(ctx)
    const { change } = await agentd.apply({ id: ctx.agent.id, harness: 'hermes', on, net: ctx.agent.net, files, browser, running, restart })
    forgetStates()
    return change
  },

  chat,

  stopRun,
}
