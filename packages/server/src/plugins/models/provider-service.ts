import { PROVIDERS, providerInfo, splitModelKey, type Provider, type ProviderId, type ProviderModel, type UpdateProvider } from '@openhut/common/models/provider.ts'
import { config } from '../../server/platform/config.ts'
import { HttpError } from '../../server/platform/http-error.ts'
import { emit } from '../../server/platform/events.ts'
import { settings, type StoredCatalog } from '../../server/platform/settings.ts'
import { connectionRecords, type Secret } from '../connections/connection-records.ts'
import type { Caller } from '../../server/team/identity.ts'
import { providers, tierOf, type ListedModel } from './providers/index.ts'

const FIRST_ON = 8

export const providerService = {
  list(): Provider[] {
    return PROVIDERS.map((info) => providerOf(info.id))
  },

  get({ id }: { id: ProviderId }): Provider {
    return providerOf(id)
  },

  connected: (id: ProviderId): boolean => providers[id].connected(),

  defaultModel(): string | undefined {
    const key = settings.defaultModel()
    const split = key ? splitModelKey(key) : undefined
    return split && providers[split.provider].connected() && catalogOf(split.provider).models.some((model) => model.id === split.model && model.on) ? key : undefined
  },

  async setDefault({ actor, model }: { actor: Caller; model: string | null }): Promise<{ object: 'default_model'; model: string | null }> {
    if (model) providerService.requireUsable({ key: model, param: 'model' })
    await settings.setDefaultModel(model)
    emit({ name: 'provider.default_model_set', actor, target: { type: 'provider', id: model ?? 'none' } })
    return { object: 'default_model', model }
  },

  catalog: (id: ProviderId): ProviderModel[] => catalogOf(id).models,

  nameOf(key: string): string | undefined {
    const split = splitModelKey(key)
    return split && catalogOf(split.provider).models.find((model) => model.id === split.model)?.name
  },

  requireUsable({ key, param }: { key: string; param: string }): void {
    const split = splitModelKey(key)
    if (!split) throw new HttpError(400, 'Use provider:model, like claude:sonnet.', { param })
    const provider = providerOf(split.provider)
    if (!provider.connected) throw new HttpError(409, `${provider.name} isn't connected on this computer. Connect it under Settings › AI Providers first.`, { param })
    const model = provider.models.find((each) => each.id === split.model)
    if (!model) throw new HttpError(409, `${provider.name} doesn't list ${split.model}. Refresh its models under Settings › AI Providers.`, { param })
    if (!model.on) throw new HttpError(409, `${model.name} is switched off. Turn it on under Settings › AI Providers first.`, { param })
  },

  async update({ actor, id, patch }: { actor: Caller; id: ProviderId; patch: UpdateProvider }): Promise<Provider> {
    const address = settings.providerBaseUrl(id)
    if (patch.baseUrl !== undefined) {
      if (patch.apiKey === undefined) throw new HttpError(400, 'Paste the API key again with a new base URL.', { param: 'apiKey' })
      if (id !== 'compatible') throw new HttpError(400, `${providerInfo(id).short} has a fixed address.`, { param: 'baseUrl' })
      await settings.setProviderBaseUrl(id, patch.baseUrl)
    }
    if (id === 'compatible' && patch.apiKey !== undefined && !settings.providerBaseUrl(id)) throw new HttpError(400, 'Enter the API base URL first, like https://api.x.ai/v1.', { param: 'baseUrl' })
    if (patch.apiKey !== undefined) await connect({ actor, id, key: patch.apiKey }).catch(async (error: unknown) => {
      if (patch.baseUrl !== undefined && address) await settings.setProviderBaseUrl(id, address)
      throw error
    })
    if (patch.models) await switchModels({ id, changes: patch.models })
    return providerOf(id)
  },

  async refresh({ id }: { id: ProviderId }): Promise<Provider> {
    requireConnected(id)
    await save({ id, listed: await providers[id].listModels() })
    return providerOf(id)
  },

  async signedIn({ id, secret }: { id: 'claude' | 'codex' | 'antigravity'; secret: Secret }): Promise<void> {
    await connectionRecords.put({ id: connectionRecords.providerId(id), value: { kind: 'provider', name: id, models: settings.catalog(id) }, secret, overwrite: true })
  },

  async disconnect({ actor, id }: { actor: Caller; id: ProviderId }): Promise<Provider> {
    await connectionRecords.remove(connectionRecords.providerId(id))
    emit({ name: 'provider.disconnected', actor, target: { type: 'provider', id } })
    return providerOf(id)
  },
}

function providerOf(id: ProviderId): Provider {
  const info = PROVIDERS.find((each) => each.id === id)
  if (!info) throw new HttpError(404, 'There is no such model provider.')
  const connected = providers[id].connected()
  const stored = settings.catalog(id)
  const key = info.kind === 'key' ? settings.providerKey(id) : ''
  const signedInAt = signedInAtOf(id)
  return {
    id, object: 'provider', kind: info.kind, name: info.name, connected,
    keyHint: key ? `${key.slice(0, 5)}…${key.slice(-4)}` : null,
    baseUrl: id === 'compatible' ? settings.providerBaseUrl(id) || null : null,
    updatedAt: connected ? stored?.at ?? signedInAt : null,
    models: connected ? catalogOf(id).models.map((model) => `${id}:${model.id}` === settings.defaultModel() ? { ...model, default: true } : model) : [],
  }
}

function signedInAtOf(id: ProviderId): string | null {
  if (id === 'claude') return settings.seatAt()
  if (id === 'codex') return settings.codexAt()
  if (id === 'antigravity') return settings.antigravityAt()
  return null
}

function catalogOf(id: ProviderId, stored = settings.catalog(id)): StoredCatalog {
  const fixed = providers[id].seed
  if (stored && !fixed.length) return stored
  const off = new Set(stored?.models.filter((model) => !model.on).map((model) => model.id))
  return { at: stored?.at ?? new Date(0).toISOString(), models: build({ listed: fixed, previous: undefined, firstOn: new Set(fixed.map((model) => model.id).filter((each) => !off.has(each))) }) }
}

async function connect({ actor, id, key }: { actor: Caller; id: ProviderId; key: string }): Promise<void> {
  const info = PROVIDERS.find((each) => each.id === id)
  if (info?.kind !== 'key') throw new HttpError(409, `${info?.short ?? 'That provider'} signs in with an account, not a key.`, { param: 'apiKey' })
  if (key.startsWith('sk-ant-') && id !== 'compatible') throw new HttpError(400, `That's a Claude API key. Use one from ${info.keysAt}, or choose Claude to sign in with your plan.`, { param: 'apiKey' })
  const found = await providers[id].listModels(key)
  if (!found.length) throw new HttpError(409, `${info.short} accepted that key but has no models for it. Try another key.`, { param: 'apiKey' })
  const models = { at: new Date().toISOString(), models: build({ listed: found, previous: settings.catalog(id)?.models, firstOn: firstOn({ id, listed: found }) }) }
  await connectionRecords.put({ id: connectionRecords.providerId(id), value: { kind: 'provider', name: id, models }, secret: { key }, overwrite: true })
  emit({ name: 'provider.connected', actor, target: { type: 'provider', id } })
}

async function save({ id, listed }: { id: ProviderId; listed: ListedModel[] }): Promise<void> {
  await setCatalog({ id, catalog: (previous) => ({ at: new Date().toISOString(), models: build({ listed, previous: previous && catalogOf(id, previous).models, firstOn: firstOn({ id, listed }) }) }) })
}

async function setCatalog({ id, catalog }: { id: ProviderId; catalog: (previous: StoredCatalog | undefined) => StoredCatalog }): Promise<void> {
  if (id === 'claude' && config.modelMode === 'test' && !settings.seatToken()) return settings.setCatalog(id, catalog(settings.catalog(id)))
  await connectionRecords.edit({ id: connectionRecords.providerId(id), change: ({ value, secret }) => ({ value: { ...value, models: catalog(value.models) }, secret }) })
}

async function switchModels({ id, changes }: { id: ProviderId; changes: { id: string; on: boolean }[] }): Promise<void> {
  requireConnected(id)
  const current = catalogOf(id)
  const unknown = changes.find((change) => !current.models.some((model) => model.id === change.id))
  if (unknown) throw new HttpError(400, `${unknown.id} isn't in the list. Refresh the models and try again.`, { param: 'models' })
  const wanted = new Map(changes.map((change) => [change.id, change.on]))
  await setCatalog({ id, catalog: (previous) => {
    const latest = previous ? catalogOf(id, previous) : current
    return { at: latest.at, models: latest.models.map((model) => ({ ...model, on: wanted.get(model.id) ?? model.on })) }
  } })
}

function requireConnected(id: ProviderId): void {
  if (!providers[id].connected()) throw new HttpError(409, `${providerInfo(id).short} isn't connected on this computer.`)
}

function firstOn({ id, listed }: { id: ProviderId; listed: ListedModel[] }): Set<string> {
  const starters = new Set(providers[id].starters)
  const picked = listed.filter((model) => starters.has(model.id))
  if (picked.length) return new Set(picked.map((model) => model.id))
  const limit = providerInfo(id).kind === 'key' ? FIRST_ON : Infinity
  return new Set([...listed].sort((a, b) => (b.created ?? 0) - (a.created ?? 0)).slice(0, limit).map((model) => model.id))
}

function build({ listed, previous, firstOn }: { listed: ListedModel[]; previous: ProviderModel[] | undefined; firstOn: Set<string> }): ProviderModel[] {
  return listed.map((model) => ({
    id: model.id, name: model.name, tier: tierOf(model.id), note: model.note,
    contextLength: model.contextLength, inputPrice: model.inputPrice, outputPrice: model.outputPrice,
    on: previous ? previous.find((each) => each.id === model.id)?.on ?? false : firstOn.has(model.id),
  }))
}
