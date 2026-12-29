import * as z from 'zod/mini'
import { providerInfo, type ProviderId } from '@openhut/common/models/provider.ts'
import { config } from '../../../server/platform/config.ts'
import { log } from '../../../server/platform/events.ts'
import { HttpError, messageOf } from '../../../server/platform/http-error.ts'
import { guardedFetch } from '../../../server/platform/network.ts'
import { settings } from '../../../server/platform/settings.ts'
import type { Upstream } from '../../../server/gateway/broker.ts'

const TIMEOUT_MS = 20_000
const KEYED_PATHS = new Set(['POST /v1/chat/completions', 'POST /v1/responses', 'GET /v1/models'])

export type ListedModel = { id: string; name: string; note: string | null; contextLength: number | null; inputPrice: number | null; outputPrice: number | null; created: number | null }
export type Route = { model: string; baseUrl?: string }
export type Provider = {
  id: ProviderId
  seed: ListedModel[]
  starters?: readonly string[]
  connected: () => boolean
  listModels: (key?: string) => Promise<ListedModel[]>
  upstream: Upstream
  route: (ctx: { gateway: string; model: string }) => Route
}

export const listed = (id: string, extra: Partial<ListedModel> = {}): ListedModel => ({ id, name: id, note: null, contextLength: null, inputPrice: null, outputPrice: null, created: null, ...extra })

export function keyed({ id, origin, listModels, starters }: { id: ProviderId; origin: string; listModels: (key: string) => Promise<ListedModel[]>; starters?: readonly string[] }): Provider {
  return {
    id,
    seed: [],
    starters,
    connected: () => !!settings.providerKey(id),
    listModels: (key) => listModels(key ?? settings.providerKey(id)),
    upstream: {
      name: id,
      origin,
      allow: ({ method, path }) => KEYED_PATHS.has(`${method} ${path}`),
      credential: async () => {
        return settings.providerKey(id) || refuse(`${providerInfo(id).name} isn't connected on this computer. Add its key under Settings, AI Providers.`)
      },
      apply: ({ out, secret }) => out.headers.set('authorization', `Bearer ${secret}`),
    },
    route: ({ gateway, model }) => ({ model, baseUrl: `${gateway}/u/${id}/v1` }),
  }
}

const NO_LIST = 'That address has no model list. Use the one before /chat/completions, like https://api.x.ai/v1.'

export async function getJson({ id, url, key, account }: { id: ProviderId; url: string; key: string; account?: string }): Promise<unknown> {
  const { name, short } = providerInfo(id)
  const headers: Record<string, string> = { authorization: `Bearer ${key}`, accept: 'application/json' }
  if (account) headers['chatgpt-account-id'] = account
  const ask = config.cloud && id === 'compatible' ? guardedFetch : fetch
  const res = await ask(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) })
    .catch((err: unknown) => {
      log.warn({ event: 'provider.unreachable', provider: id, error: messageOf(err) })
      if (id === 'compatible') throw new HttpError(502, `Nothing answered at that address. ${config.cloud ? 'It has to be one anyone on the internet can reach.' : 'Check it and try again.'}`, { param: 'baseUrl' })
      throw new HttpError(502, `${name} didn't answer. Check your connection and try again.`)
    })
  if (res.status === 401 || res.status === 403) throw new HttpError(400, `${short} refused that key. Check it and try again.`, { param: 'apiKey' })
  if (id === 'compatible' && res.status === 404) throw new HttpError(400, NO_LIST, { param: 'baseUrl' })
  if (!res.ok) throw new HttpError(502, `${name} couldn't list its models. Try again in a minute.`)
  return res.json().catch(() => { if (id === 'compatible') throw new HttpError(400, NO_LIST, { param: 'baseUrl' }); throw new HttpError(502, `${name} sent a model list OpenHut can't read. Try again in a minute.`) })
}

export function parse<S extends z.ZodMiniType>({ id, schema, body }: { id: ProviderId; schema: S; body: unknown }): z.output<S> {
  const parsed = z.safeParse(schema, body)
  if (!parsed.success) throw new HttpError(502, `${providerInfo(id).name} sent a model list OpenHut can't read. Try again in a minute.`)
  return parsed.data
}

export function refuse(message: string): never {
  throw new HttpError(409, message)
}
