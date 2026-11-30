import type { Harness } from '../../core/agent.ts'
import { agentd, forgetStates } from '../../server/platform/agentd.ts'
import { chat } from './chat.ts'
import { written } from './events.ts'
import { render } from './render.ts'

const souls = new Map<string, string>()

export const hermes: Harness = {
  id: 'hermes',
  channels: ['slack', 'telegram', 'whatsapp'],

  async setup({ ctx, on, browser, running, restart = true }) {
    const files = render(ctx)
    const { change } = await agentd.apply({ id: ctx.agent.id, harness: 'hermes', on, net: ctx.agent.net, files, browser, running, restart })
    forgetStates()
    const before = souls.get(ctx.agent.id)
    souls.set(ctx.agent.id, files['SOUL.md'])
    if (before !== undefined && before !== files['SOUL.md']) await written({ id: ctx.agent.id, ref: { kind: 'instructions', name: 'SOUL' }, by: 'person' })
    return change
  },

  forget: (id) => souls.delete(id),

  chat,
}
