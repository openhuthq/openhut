import { PROVIDERS } from '@openhut/common/models/provider.ts'
import { removal } from '../bots/removal.ts'
import { db } from '../platform/db.ts'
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
  'provider.connected': ({ target }) => firstModel(target?.id),
  'admin.codex_signed_in': () => firstModel('codex'),
  'admin.antigravity_signed_in': () => firstModel('antigravity'),
  'admin.updated': ({ target }) => Array.isArray(target?.fields) && target.fields.includes('seatToken') ? firstModel('claude') : undefined,
  'provider.attempted': ({ properties }) => track.event({ name: properties?.reason ? 'model_failed' : 'model_picked', properties }),
  'person.asked': ({ properties }) => firstMessage(properties?.wording),
  'run.finished': async ({ target, properties }) => {
    if (!target) return
    const compute = await metered()
    const cost = await compute?.read({ botId: String(target.agentId) })
    await track.event({ name: 'run_finished', key: `run:${target.id}`, properties: { ...properties, ...cost !== undefined && { cost_usd: cost } } })
    await compute?.settle()
  },
  'agent.created': () => track.identify(),
  'agent.deleted': () => track.identify(),
  'agent.paused': ({ target }) => target && stopped({ botId: target.id }),
}

export const rawEvents = {
  async start(): Promise<void> {
    await orgScope.each(async () => {
      await track.identify({ startup: true })
      if (hasModel()) await settings.setModelSeen()
      if (!settings.messageSeen() && await hasMessage()) await settings.setMessageSeen()
    })
    listen((event) => {
      const heard = HEARD[event.name]
      if (heard) void Promise.resolve(heard(event)).catch((err: unknown) => log.warn({ event: 'track.failed', name: event.name, error: messageOf(err) }))
    })
    removal.on((botId) => stopped({ botId, deleted: true }))
    void metered().then((compute) => compute?.boot())
  },
}

async function firstModel(model?: string): Promise<void> {
  if (settings.modelSeen()) return
  await settings.setModelSeen()
  await track.event({ name: 'model_connected', properties: { model } })
}

async function firstMessage(wording: unknown): Promise<void> {
  if (settings.messageSeen()) return
  await settings.setMessageSeen()
  await track.event({ name: 'first_message_sent', key: 'first_message', properties: { wording } })
}

async function stopped({ botId, deleted = false }: { botId: string; deleted?: boolean }): Promise<void> {
  const compute = await metered()
  const cost = await compute?.read({ botId })
  if (cost !== undefined && (cost > 0 || !deleted)) await track.event({ name: 'container_stopped', properties: { cost_usd: cost } })
  await compute?.settle()
}

async function hasMessage(): Promise<boolean> {
  return !!await db.selectFrom('message').select('id').where('body', 'like', '%"role":"user"%').limit(1).executeTakeFirst()
}

function hasModel(): boolean {
  return PROVIDERS.some(({ id }) => providerService.connected(id))
}
