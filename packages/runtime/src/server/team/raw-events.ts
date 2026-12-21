import { PROVIDERS } from '@openhut/common/models/provider.ts'
import { removal } from '../bots/removal.ts'
import { listen, log, type AppEvent } from '../platform/events.ts'
import { messageOf } from '../platform/http-error.ts'
import { orgScope } from '../platform/org-scope.ts'
import { settings } from '../platform/settings.ts'
import { track } from '../platform/track.ts'
import { hosted } from './hosted.ts'
import { providerService } from '../../plugins/models/provider-service.ts'

const metered = async () => (await hosted())?.compute

const HEARD: Record<string, (event: AppEvent) => Promise<void> | void> = {
  'person.joined': ({ target }) => target?.role === 'owner' ? undefined : track.event({ name: 'member_joined' }),
  'provider.connected': firstModel,
  'admin.codex_signed_in': firstModel,
  'admin.antigravity_signed_in': firstModel,
  'admin.updated': ({ target }) => Array.isArray(target?.fields) && target.fields.includes('seatToken') ? firstModel() : undefined,
  'run.finished': async ({ target, properties }) => {
    if (!target) return
    const compute = await metered()
    const cost = await compute?.read({ botId: String(target.agentId) })
    await track.event({ name: 'run_finished', key: `run:${target.id}`, properties: { ...properties, ...cost !== undefined && { cost_usd: cost } } })
    await compute?.settle()
  },
  'agent.paused': ({ target }) => target && stopped({ botId: target.id }),
}

export const rawEvents = {
  async start(): Promise<void> {
    await orgScope.each(async () => { if (hasModel()) await settings.setModelSeen() })
    listen((event) => {
      const heard = HEARD[event.name]
      if (heard) void Promise.resolve(heard(event)).catch((err: unknown) => log.warn({ event: 'track.failed', name: event.name, error: messageOf(err) }))
    })
    removal.on((botId) => stopped({ botId, deleted: true }))
    void metered().then((compute) => compute?.boot())
  },
}

async function firstModel(): Promise<void> {
  if (settings.modelSeen()) return
  await settings.setModelSeen()
  await track.event({ name: 'model_connected' })
}

async function stopped({ botId, deleted = false }: { botId: string; deleted?: boolean }): Promise<void> {
  const compute = await metered()
  const cost = await compute?.read({ botId })
  if (cost !== undefined && (cost > 0 || !deleted)) await track.event({ name: 'container_stopped', properties: { cost_usd: cost } })
  await compute?.settle()
}

function hasModel(): boolean {
  return PROVIDERS.some(({ id }) => providerService.connected(id))
}
