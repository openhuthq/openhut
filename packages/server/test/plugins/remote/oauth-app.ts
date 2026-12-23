import assert from 'node:assert/strict'
import { get } from 'node:http'
import type { AddressInfo } from 'node:net'
import Fastify, { type FastifyInstance } from 'fastify'
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { UnauthorizedError, type OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import type { OAuthClientInformationMixed, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js'
import type { McpScope } from '@openhut/common/team/mcp.ts'
import { remote } from '../../../src/plugins/remote/index.ts'
import type { Plugin } from '../../../src/core/plugin.ts'
import { answerErrors } from '../../../src/server/platform/http-error.ts'
import { orgScope } from '../../../src/server/platform/org-scope.ts'
import { botController } from '../../../src/server/bots/bot-controller.ts'
import { authController } from '../../../src/server/team/auth-controller.ts'
import { openSession, setSessionCookie } from '../../../src/server/team/identity.ts'

export async function serve({ port = 0 }: { port?: number } = {}): Promise<{ app: FastifyInstance; origin: string }> {
  const app = Fastify({ rewriteUrl: (req) => orgScope.rewriteUrl(req) })
  answerErrors(app)
  orgScope.hooks(app)
  app.setValidatorCompiler(validatorCompiler)
  app.setSerializerCompiler(serializerCompiler)
  await app.register(authController)
  await app.register(botController, { prefix: '/api/bots' })
  for (const [prefix, routes] of Object.entries((remote as Plugin).routes!())) await app.register(routes, { prefix })
  app.get('/sign-in-as/:account', async (req, reply) => {
    await setSessionCookie({ reply, token: await openSession({ accountId: (req.params as { account: string }).account }) })
    return {}
  })
  await app.listen({ port, host: '127.0.0.1' })
  return { app, origin: `http://127.0.0.1:${(app.server.address() as AddressInfo).port}` }
}

export async function cookieOf({ origin, account }: { origin: string; account: string }): Promise<string> {
  return (await fetch(`${origin}/sign-in-as/${account}`)).headers.getSetCookie().map((each) => each.split(';')[0]).join('; ')
}

function visit({ url, cookie }: { url: string; cookie: string }): Promise<string> {
  return new Promise((resolve, reject) => {
    get(url, { headers: { cookie, accept: 'text/html', 'sec-fetch-mode': 'navigate' } }, (res) => {
      res.resume()
      if (!res.headers.location) return reject(new Error(`${url} answered ${res.statusCode} with no redirect`))
      resolve(new URL(res.headers.location, url).href)
    }).on('error', reject)
  })
}

export function aiApp({ name = 'Claude Code', redirect = 'http://localhost:33418/callback' }: { name?: string; redirect?: string } = {}) {
  let client: OAuthClientInformationMixed | undefined
  let tokens: OAuthTokens | undefined
  let verifier = ''
  let opened: URL | undefined
  const provider: OAuthClientProvider = {
    redirectUrl: redirect,
    clientMetadata: { client_name: name, redirect_uris: [redirect], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' },
    clientInformation: () => client,
    saveClientInformation: (made) => { client = made },
    tokens: () => tokens,
    saveTokens: (made) => { tokens = made },
    redirectToAuthorization: (url) => { opened = url },
    saveCodeVerifier: (made) => { verifier = made },
    codeVerifier: () => verifier,
    invalidateCredentials: () => { tokens = undefined },
  }
  return {
    id: () => client!.client_id,
    tokens: () => tokens,
    expire: () => { if (tokens) tokens = { ...tokens, access_token: 'expired' } },
    async tools(address: string): Promise<string[]> {
      const mcp = new Client({ name, version: '1' })
      await mcp.connect(new StreamableHTTPClientTransport(new URL(address), { authProvider: provider }))
      const { tools } = await mcp.listTools()
      await mcp.close()
      return tools.map((tool) => tool.name)
    },
    async ask({ address, cookie = '' }: { address: string; cookie?: string }): Promise<URL> {
      await assert.rejects(this.tools(address), UnauthorizedError)
      return new URL(await visit({ url: await visit({ url: opened!.href, cookie }), cookie }))
    },
    async answer({ page, cookie, scopes, accept = true }: { page: URL; cookie: string; scopes: McpScope[]; accept?: boolean }): Promise<{ status: number; url?: URL; message?: string }> {
      const team = page.href.slice(0, page.href.indexOf('/allow-app'))
      const res = await fetch(`${team}/api/mcp-requests`, { method: 'POST', headers: { cookie, 'content-type': 'application/json', 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'cf-ipcountry': 'GB' }, body: JSON.stringify({ query: page.search.slice(1), accept, scopes }) })
      const body = await res.json() as { url?: string; error?: { message: string } }
      return { status: res.status, url: body.url ? new URL(body.url) : undefined, message: body.error?.message }
    },
    async finish({ address, url }: { address: string; url: URL }): Promise<void> {
      await new StreamableHTTPClientTransport(new URL(address), { authProvider: provider }).finishAuth(url.searchParams.get('code')!)
    },
  }
}

export async function api<T>({ url, cookie, method = 'GET', body }: { url: string; cookie: string; method?: string; body?: object }): Promise<T> {
  return await (await fetch(url, { method, headers: { cookie, ...body && { 'content-type': 'application/json' } }, ...body && { body: JSON.stringify(body) } })).json() as T
}
