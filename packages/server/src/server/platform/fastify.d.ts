import type {
  FastifyBaseLogger,
  FastifySchema,
  FastifyTypeProvider,
  FastifyTypeProviderDefault,
  RawReplyDefaultExpression,
  RawRequestDefaultExpression,
  RawServerBase,
  RawServerDefault,
  RouteGenericInterface,
} from 'fastify'
import type { Caller } from '../team/identity.ts'
import type { FastifyRouteSecurity } from './security-access.ts'

declare module 'fastify' {
  export interface FastifyContextConfig {
    security: FastifyRouteSecurity
  }

  export interface FastifyRequest<
    RouteGeneric = unknown,
    RawServer = unknown,
    RawRequest = unknown,
    SchemaCompiler = unknown,
    TypeProvider = unknown,
    ContextConfig extends FastifyContextConfig = FastifyContextConfig,
    Logger = unknown,
    RequestType = unknown,
  > {
    actor: ContextConfig['security'] extends { kind: 'member' | 'admin' | 'owner' | 'bot' | 'connection' }
      ? Caller
      : undefined
    accountId: ContextConfig['security'] extends { kind: 'cloud_account' }
      ? string
      : undefined
    botId: ContextConfig['security'] extends { kind: 'bot'; source: { optional: true } }
      ? string | undefined
      : ContextConfig['security'] extends { kind: 'bot' }
        ? string
        : undefined
    rateLimited?: boolean
  }

  export interface RouteShorthandOptions<
    RawServer extends RawServerBase = RawServerDefault,
    RawRequest extends RawRequestDefaultExpression<RawServer> = RawRequestDefaultExpression<RawServer>,
    RawReply extends RawReplyDefaultExpression<RawServer> = RawReplyDefaultExpression<RawServer>,
    RouteGeneric extends RouteGenericInterface = RouteGenericInterface,
    ContextConfig extends FastifyContextConfig = FastifyContextConfig,
    SchemaCompiler extends FastifySchema = FastifySchema,
    TypeProvider extends FastifyTypeProvider = FastifyTypeProviderDefault,
    Logger extends FastifyBaseLogger = FastifyBaseLogger,
  > {
    config: FastifyContextConfig & ContextConfig
  }
}
