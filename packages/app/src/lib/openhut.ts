import { ApiError, List } from '@openhut/common/api.ts'
import { Bot, Grant } from '@openhut/common/bots/bot.ts'
import { Me } from '@openhut/common/team/team.ts'
import { toast as sonner } from 'sonner'
import { isStale, noteBuild, STALE_MESSAGE } from '@/lib/build'
import { BASE, withBase } from '@/lib/base'
import { cloudInit } from '@/lib/cloud-init'
import { asked } from '@/lib/early'
import { onOwnConnection } from '@/lib/own-connection'
import { throughWake } from '@/lib/waking'

type Where = { computer?: string; of?: string }

type Schema<T> = { safeParse: (data: unknown) => { success: true; data: T } | { success: false } }
const BOT_LIST = List(Bot)
// Drafts are kept and the next page opens on the new version by itself, so this only offers it sooner.
const UPDATED_MS = 15_000

export class RequestError extends Error {
  readonly status: number
  readonly param: string | undefined

  constructor({ message, status, param }: { message: string; status: number; param?: string }) {
    super(message)
    this.status = status
    this.param = param
  }
}

export async function request<T>({ schema, path, method = 'GET', body, keepalive, signal }: Where & { schema: Schema<T>; path: string; method?: string; body?: unknown; keepalive?: boolean; signal?: AbortSignal }): Promise<T> {
  const response = await openhut.fetch({ path, init: { method, keepalive, signal, ...payloadOf(body) } })
  const payload: unknown = await response.json().catch(() => null)
  if (!response.ok) throw isStale() ? new RequestError({ message: STALE_MESSAGE, status: response.status }) : failure({ status: response.status, payload })
  const parsed = schema.safeParse(payload)
  if (!parsed.success) throw new RequestError({ message: isStale() ? STALE_MESSAGE : 'OpenHut got an answer it doesn’t understand. Reload the page and try again.', status: response.status })
  return parsed.data
}

export async function requestBlob({ path, signal, headers }: Where & { path: string; signal?: AbortSignal; headers?: HeadersInit }): Promise<Blob> {
  const response = await openhut.fetch({ path, init: { signal, headers } })
  if (!response.ok) throw failure({ status: response.status, payload: await response.json().catch(() => null) })
  return response.blob()
}

export const openhut = {
  fetch: async ({ path, init }: { path: string; init?: RequestInit }): Promise<Response> => {
    const send = (to: string, how?: RequestInit) => throughWake({ send: async () => await asked({ path: to, method: how?.method }) ?? fetch(withBase(to), how).catch(unreachable), signal: how?.signal })
    const response = await send(path, BASE && init ? await onOwnConnection({ path, init, send }) : init)
    if (noteBuild(response.headers.get('x-openhut-build'))) sonner('OpenHut updated', { id: 'openhut-updated', duration: UPDATED_MS, action: { label: 'Reload', onClick: () => location.reload() } })
    return response
  },
  cloud: ({ url, init }: { url: string; init?: RequestInit }): Promise<Response> => fetch(url, cloudInit(init)),
  agents: {
    list: async (): Promise<Bot[]> => (await request({ schema: BOT_LIST, path: '/api/bots' })).data,
  },
  connections: {
    grant: ({ connection, bot }: { connection: string; bot: string }): Promise<Grant> => request({ schema: Grant, path: '/api/connection-access', method: 'POST', body: { agentId: bot, connectionId: connection } }),
  },
  account: {
    me: (): Promise<Me> => request({ schema: Me, path: '/api/me' }),
  },
  github: {
    publicOrgs: async ({ login, signal }: { login: string; signal: AbortSignal }): Promise<unknown> => {
      const response = await fetch(`https://api.github.com/users/${encodeURIComponent(login)}/orgs`, { signal })
      return response.ok ? response.json() : []
    },
  },
}

function unreachable(error: unknown): never {
  throw error instanceof TypeError ? new TypeError('Can’t reach OpenHut. Check your connection and try again.') : error
}

function payloadOf(body: unknown): RequestInit {
  if (body instanceof Blob) return { body, headers: { 'content-type': 'application/octet-stream' } }
  if (body === undefined) return {}
  return { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }
}

function failure({ status, payload }: { status: number; payload: unknown }): RequestError {
  const parsed = ApiError.safeParse(payload)
  if (!parsed.success) return new RequestError({ message: status === 413 ? 'That file is too big for the proxy in front of OpenHut. Raise its upload limit, or attach a smaller file.' : 'OpenHut didn’t answer. Try again in a moment.', status })
  return new RequestError({ message: parsed.data.error.message, status, param: parsed.data.error.param })
}
