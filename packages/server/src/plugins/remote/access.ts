import { requireMcpAuth } from '@better-auth/mcp'
import type { FastifyRequest } from 'fastify'
import { McpScope } from '@openhut/common/team/mcp.ts'
import { errorBody, HttpError } from '../../server/platform/http-error.ts'
import { auth } from '../../server/team/auth.ts'
import { devCaller, headersOf, type Caller } from '../../server/team/identity.ts'
import { mcpAddress, mcpApps } from './apps-service.ts'

export type McpAccess = { caller: Caller; app?: string; scopes: ReadonlySet<McpScope> }

export const ASKED_SCOPES = [...McpScope.options, 'offline_access']

export const metadataAddress = (): string => {
  const { origin, pathname } = new URL(mcpAddress())
  return `${origin}/.well-known/oauth-protected-resource${pathname}`
}

export async function withAccess({ req, run }: { req: FastifyRequest; run: (access: McpAccess) => Promise<Response> }): Promise<Response> {
  const { origin } = req.headers
  if (origin && origin !== new URL(mcpAddress()).origin) throw new HttpError(403, 'Requests from other websites aren’t allowed here.')
  const developer = await devCaller(req)
  if (developer) return run({ caller: developer, scopes: new Set(await mcpApps.feedback(developer) ? McpScope.options : McpScope.options.filter((scope) => scope !== 'feedback')) })
  const guarded = requireMcpAuth(auth() as unknown as Parameters<typeof requireMcpAuth>[0], async (_request, claims) => {
    const access = await mcpApps.open({ req, accountId: String(claims.sub), clientId: String(claims.azp), issuedAt: Number(claims.iat) })
    return access ? run(access) : signInAgain()
  }, { resource: mcpAddress(), challengeScopes: ASKED_SCOPES })
  return guarded(new Request(mcpAddress(), { method: 'POST', headers: headersOf(req) }))
}

function signInAgain(): Response {
  return Response.json(errorBody({ status: 401, message: 'This app was removed from OpenHut. Sign in again to use it.' }), {
    status: 401,
    headers: { 'www-authenticate': `Bearer error="invalid_token", resource_metadata="${metadataAddress()}", scope="${ASKED_SCOPES.join(' ')}"` },
  })
}
