import { ApiError, List } from '@openhut/common/api.ts'
import { Computer as ComputerSchema } from '@openhut/common/computers/computer.ts'
import { Agent, Grant } from '@openhut/common/agents/agent.ts'
import { Me } from '@openhut/common/team/team.ts'
import { toast as sonner } from 'sonner'
import type { Computer, Features } from '@/lib/computers'
import { isStale, noteBuild, STALE_MESSAGE } from '@/lib/build'
import { withBase } from '@/lib/base'
import { cloudInit } from '@/lib/cloud-init'
import { throughWake } from '@/lib/waking'

export type { Computer, Features }
export type Where = { computer?: string; of?: string }
export type OpenHutAgent = Agent & { computer: string; online: boolean }

type Schema<T> = { safeParse: (data: unknown) => { success: true; data: T } | { success: false } }
export const HERE = 'here'
const AGENT_LIST = List(Agent)
const COMPUTER_LIST = List(ComputerSchema)

export class RequestError extends Error {
  readonly status: number
  readonly param: string | undefined

  constructor({ message, status, param }: { message: string; status: number; param?: string }) {
    super(message)
    this.status = status
    this.param = param
  }
}

export async function request<T>({ schema, path, method = 'GET', body, keepalive }: Where & { schema: Schema<T>; path: string; method?: string; body?: unknown; keepalive?: boolean }): Promise<T> {
  const response = await openhut.fetch({ path, init: { method, keepalive, ...payloadOf(body) } })
  const payload: unknown = await response.json().catch(() => null)
  if (!response.ok) throw isStale() ? new RequestError({ message: STALE_MESSAGE, status: response.status }) : failure({ status: response.status, payload })
  const parsed = schema.safeParse(payload)
  if (!parsed.success) throw new RequestError({ message: isStale() ? STALE_MESSAGE : 'OpenHut got an answer it doesn\'t understand. Update OpenHut and try again.', status: response.status })
  return parsed.data
}

export async function requestBlob({ path, signal }: Where & { path: string; signal?: AbortSignal }): Promise<Blob> {
  const response = await openhut.fetch({ path, init: { signal } })
  if (!response.ok) throw failure({ status: response.status, payload: await response.json().catch(() => null) })
  return response.blob()
}

export const openhut = {
  fetch: async ({ path, init }: { path: string; init?: RequestInit }): Promise<Response> => {
    const response = await throughWake({ send: () => fetch(withBase(path), init), signal: init?.signal })
    if (noteBuild(response.headers.get('x-openhut-build'))) sonner('OpenHut updated', { description: 'Reload to get the new version.', id: 'openhut-updated', duration: Infinity, dismissible: false, action: { label: 'Reload', onClick: () => location.reload() } })
    return response
  },
  cloud: ({ url, init }: { url: string; init?: RequestInit }): Promise<Response> => fetch(url, cloudInit(init)),
  agents: {
    list: async (): Promise<OpenHutAgent[]> => (await request({ schema: AGENT_LIST, path: '/api/agents' })).data.map(here),
  },
  connections: {
    grant: ({ connection, agent }: { connection: string; agent: string }): Promise<Grant> => request({ schema: Grant, path: '/api/connection-access', method: 'POST', body: { agentId: agent, connectionId: connection } }),
  },
  computers: {
    list: async (): Promise<Computer[]> => (await request({ schema: COMPUTER_LIST, path: '/api/computers' })).data,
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

export function here(agent: Agent): OpenHutAgent {
  return { ...agent, computer: agent.runsOn ?? HERE, online: true }
}

function payloadOf(body: unknown): RequestInit {
  if (body instanceof Blob) return { body, headers: { 'content-type': 'application/octet-stream' } }
  if (body === undefined) return {}
  return { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }
}

function failure({ status, payload }: { status: number; payload: unknown }): RequestError {
  const parsed = ApiError.safeParse(payload)
  if (!parsed.success) return new RequestError({ message: 'Something went wrong. Try again in a moment.', status })
  return new RequestError({ message: parsed.data.error.message, status, param: parsed.data.error.param })
}
