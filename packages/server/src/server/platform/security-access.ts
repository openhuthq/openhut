import type { WebSocket } from '@fastify/websocket'
import type {
  FastifyBaseLogger,
  FastifyContextConfig,
  FastifyInstance,
  FastifyRequest,
  FastifySchema,
  FastifyTypeProvider,
  RawReplyDefaultExpression,
  RawRequestDefaultExpression,
  RawServerBase,
  RawServerDefault,
  RouteGenericInterface,
  RouteHandlerMethod,
  RouteShorthandOptions,
} from 'fastify'
import type { FastifyPluginAsyncZod, ZodTypeProvider } from 'fastify-type-provider-zod'

export type RateLimitKey = 'ip' | 'email' | 'actor' | 'param:id' | 'param:token'

export type RateLimitPolicy =
  | { bucket: string; max: number; windowMs?: number; by: readonly RateLimitKey[]; onLimit?: 'throw' | 'mark' }
  | { exempt: true; reason: string }

export type BotAccessLevel = 'visible' | 'use' | 'owner'

export type BotTable = 'channel' | 'thread' | 'routine' | 'webhook' | 'agent_key' | 'ask'

export type BotSource =
  | { from: 'param'; key?: string }
  | { from: 'query'; key?: string; optional?: boolean }
  | { from: 'body'; key?: string }
  | { from: 'table'; table: BotTable; paramKey?: string }

export type ConnectionAccessLevel = 'read' | 'manage'

export type WebhookVerifier = 'slack' | 'telegram' | 'inbox'

export type WebSocketKind = 'member' | 'bot_use' | 'computer'

export const RateLimits = {
  authSignIn: { bucket: 'auth-all', max: 120, windowMs: 60_000, by: ['ip'] } as const,
  authResetRequest: { bucket: 'reset-req', max: 5, by: ['ip', 'email'] } as const,
  authResetFinish: { bucket: 'reset-finish', max: 15, by: ['ip'] } as const,
  authJoin: { bucket: 'join', max: 20, by: ['ip', 'email'] } as const,
  inviteRead: { bucket: 'invite', max: 30, by: ['ip'] } as const,
  passCreate: { bucket: 'pass', max: 120, windowMs: 60_000, by: ['actor'] } as const,
  phoneCodeCreate: { bucket: 'phone-create', max: 20, by: ['actor'] } as const,
  phoneCodeRedeem: { bucket: 'phone', max: 30, by: ['ip'], onLimit: 'mark' } as const,
  desktopCodeRedeem: { bucket: 'desktop', max: 20, by: ['ip'] } as const,
  chatIdentityLink: { bucket: 'chat-link', max: 20, by: ['ip'] } as const,
  cloudSlugCheck: { bucket: 'slug-check', max: 60, windowMs: 60_000, by: ['actor', 'ip'] } as const,
  sharedArtifact: { bucket: 'shared-art', max: 60, windowMs: 60_000, by: ['ip'] } as const,
  artifactFile: { bucket: 'art-file', max: 300, windowMs: 60_000, by: ['ip'] } as const,
  webhookInbound: { bucket: 'webhook', max: 120, windowMs: 60_000, by: ['param:id', 'ip'] } as const,
  oauthCallback: { bucket: 'oauth-cb', max: 30, by: ['ip'] } as const,
  githubLaunch: { bucket: 'gh-launch', max: 20, by: ['ip'] } as const,
  publicSetup: { bucket: 'setup', max: 120, windowMs: 60_000, by: ['ip'] } as const,
  computerSetup: { bucket: 'computer-setup', max: 30, by: ['ip'] } as const,
  computerVersion: { bucket: 'computer-version', max: 60, windowMs: 60_000, by: ['ip'] } as const,
  health: { exempt: true, reason: 'Container health probe' } as const,
  signOut: { exempt: true, reason: 'Idempotent session termination' } as const,
} as const satisfies Record<string, RateLimitPolicy>

export const securityAccess = {
  public: (rateLimit: RateLimitPolicy) => ({
    kind: 'public',
    rateLimit,
  } as const),

  member: (rateLimit?: RateLimitPolicy) => ({
    kind: 'member',
    rateLimit,
  } as const),

  admin: (rateLimit?: RateLimitPolicy) => ({
    kind: 'admin',
    rateLimit,
  } as const),

  owner: (rateLimit?: RateLimitPolicy) => ({
    kind: 'owner',
    rateLimit,
  } as const),

  cloudAccount: (rateLimit?: RateLimitPolicy) => ({
    kind: 'cloud_account',
    rateLimit,
  } as const),

  localSocket: () => ({
    kind: 'local_socket',
  } as const),

  bot: ({ level, source, rateLimit }: { level: BotAccessLevel; source: BotSource; rateLimit?: RateLimitPolicy }) => ({
    kind: 'bot',
    level,
    source,
    rateLimit,
  } as const),

  connection: ({ level, paramKey = 'id' }: { level: ConnectionAccessLevel; paramKey?: string }) => ({
    kind: 'connection',
    level,
    paramKey,
  } as const),

  webhook: ({ verifier, rateLimit }: { verifier: WebhookVerifier; rateLimit: RateLimitPolicy }) => ({
    kind: 'webhook',
    verifier,
    rateLimit,
  } as const),

  websocket: (mode: WebSocketKind) => ({
    kind: 'websocket',
    mode,
  } as const),
}

export type FastifyRouteSecurity = ReturnType<(typeof securityAccess)[keyof typeof securityAccess]>

type ZodInstance = FastifyInstance<RawServerDefault, RawRequestDefaultExpression, RawReplyDefaultExpression, FastifyBaseLogger, ZodTypeProvider>

type SecuredRouteMethod<
  RawServer extends RawServerBase = RawServerDefault,
  RawRequest extends RawRequestDefaultExpression<RawServer> = RawRequestDefaultExpression<RawServer>,
  RawReply extends RawReplyDefaultExpression<RawServer> = RawReplyDefaultExpression<RawServer>,
  TypeProvider extends FastifyTypeProvider = ZodTypeProvider,
  Logger extends FastifyBaseLogger = FastifyBaseLogger,
> = {
  <
    RouteGeneric extends RouteGenericInterface = RouteGenericInterface,
    const ContextConfig extends { security: { readonly kind: 'websocket'; readonly mode: WebSocketKind } } = { security: { readonly kind: 'websocket'; readonly mode: WebSocketKind } },
    const SchemaCompiler extends FastifySchema = FastifySchema,
  >(
    path: string,
    opts: Omit<RouteShorthandOptions<RawServer, RawRequest, RawReply, RouteGeneric, ContextConfig, SchemaCompiler, TypeProvider, Logger>, 'config'> & { websocket: true; config: ContextConfig },
    handler: (socket: WebSocket, req: FastifyRequest<RouteGeneric, RawServer, RawRequest, SchemaCompiler, TypeProvider, ContextConfig, Logger>) => void | Promise<void>,
  ): FastifyInstance<RawServer, RawRequest, RawReply, Logger, TypeProvider>
  <
    RouteGeneric extends RouteGenericInterface = RouteGenericInterface,
    const ContextConfig extends FastifyContextConfig = FastifyContextConfig,
    const SchemaCompiler extends FastifySchema = FastifySchema,
  >(
    path: string,
    opts: Omit<RouteShorthandOptions<RawServer, RawRequest, RawReply, RouteGeneric, ContextConfig, SchemaCompiler, TypeProvider, Logger>, 'config'> & { config: ContextConfig },
    handler: RouteHandlerMethod<RawServer, RawRequest, RawReply, RouteGeneric, ContextConfig, SchemaCompiler, TypeProvider, Logger>,
  ): FastifyInstance<RawServer, RawRequest, RawReply, Logger, TypeProvider>
}

export type SecuredApp = Omit<ZodInstance, 'get' | 'post' | 'patch' | 'put' | 'delete' | 'all' | 'head' | 'options'> & {
  get: SecuredRouteMethod
  post: SecuredRouteMethod
  patch: SecuredRouteMethod
  put: SecuredRouteMethod
  delete: SecuredRouteMethod
  all: SecuredRouteMethod
  head: SecuredRouteMethod
  options: SecuredRouteMethod
}

export type SecuredController = (app: SecuredApp) => Promise<void>

export function defineController(controller: SecuredController): FastifyPluginAsyncZod {
  return async (app) => {
    const { enforceSecurity } = await import('./security.ts')
    enforceSecurity(app)
    await controller(app as unknown as SecuredApp)
  }
}
