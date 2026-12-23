import type { FastifyInstance } from 'fastify'
import { HttpError } from '../../server/platform/http-error.ts'
import { orgScope } from '../../server/platform/org-scope.ts'
import { actingAs } from '../../server/team/identity.ts'
import type { McpScope } from '@openhut/common/team/mcp.ts'
import type { McpAccess } from './access.ts'

type Call = { method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'; path: string; query?: Record<string, string | undefined>; body?: object; scope?: McpScope }
export type Api = <T>(call: Call) => Promise<T>

export function apiFor({ app, access: { caller, scopes } }: { app: Pick<FastifyInstance, 'inject'>; access: McpAccess }): Api {
  return async <T>({ method = 'GET', path, query = {}, body, scope = method === 'GET' ? 'read' : 'manage' }: Call): Promise<T> => {
    if (!scopes.has(scope)) throw new HttpError(403, `This app wasn’t given “${scope}” access. The person can change that in Settings › Security.`)
    const org = orgScope.single ? '' : `/${orgScope.slugOf(orgScope.current())}`
    const search = new URLSearchParams(Object.entries(query).flatMap(([key, value]) => value === undefined ? [] : [[key, value]])).toString()
    return actingAs(caller, async (headers) => {
      const answer = await app.inject({ method, url: `${org}${path}${search && `?${search}`}`, headers, ...body && { payload: body } })
      if (answer.statusCode >= 400) throw new HttpError(answer.statusCode, messageIn(answer.body))
      return (answer.body ? JSON.parse(answer.body) : {}) as T
    })
  }
}

function messageIn(body: string): string {
  try {
    return (JSON.parse(body) as { error: { message: string } }).error.message
  } catch {
    return 'OpenHut couldn’t do that.'
  }
}
