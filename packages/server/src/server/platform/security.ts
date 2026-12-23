import type { FastifyInstance, FastifyRequest } from 'fastify'
import { botService } from '../bots/bot-service.ts'
import { admin, isAdmin, requireLocal, sessionAccount, who, type Caller } from '../team/identity.ts'
import { db } from './db.ts'
import { HttpError } from './http-error.ts'
import { clientOf, normalizeEmail, rateLimit } from './rate-limit.ts'
import type { BotAccessLevel, BotSource, FastifyRouteSecurity, RateLimitKey, RateLimitPolicy } from './security-access.ts'

export { defineController, RateLimits, securityAccess } from './security-access.ts'

const CHECKED = Symbol('security.checked')
const installed = new WeakSet<FastifyInstance>()

export function enforceSecurity(app: FastifyInstance): void {
  if (installed.has(app)) return
  installed.add(app)

  app.addHook('onRoute', (route) => {
    const security = (route.config as { security?: FastifyRouteSecurity } | undefined)?.security
    if (!security) throw new Error(`Route ${String(route.method)} ${route.url} is missing config.security.`)
  })

  app.addHook('preHandler', async (req) => {
    const marked = req as FastifyRequest & { [CHECKED]?: true }
    if (marked[CHECKED]) return
    marked[CHECKED] = true
    if (req.is404) return
    const security = (req.routeOptions.config as { security?: FastifyRouteSecurity } | undefined)?.security
    if (!security) throw new HttpError(500, 'This route has no security rule configured.')
    await applySecurity({ req, security })
  })
}

async function applySecurity({ req, security }: { req: FastifyRequest; security: FastifyRouteSecurity }): Promise<void> {
  switch (security.kind) {
    case 'websocket':
      return
    case 'public':
      applyRateLimit({ req, policy: security.rateLimit })
      return
    case 'webhook':
      applyRateLimit({ req, policy: security.rateLimit })
      return
    case 'local_socket':
      await requireLocal(req)
      return
    case 'cloud_account': {
      const accountId = await sessionAccount(req)
      if (!accountId) throw new HttpError(401, 'Sign in to OpenHut Cloud first.')
      assign(req, 'accountId', accountId)
      if (security.rateLimit) applyRateLimit({ req, policy: security.rateLimit, actorId: accountId })
      return
    }
    case 'member': {
      const caller = await who(req)
      assign(req, 'actor', caller)
      if (security.rateLimit) applyRateLimit({ req, policy: security.rateLimit, actorId: caller.id })
      return
    }
    case 'admin': {
      const caller = await admin(req)
      assign(req, 'actor', caller)
      if (security.rateLimit) applyRateLimit({ req, policy: security.rateLimit, actorId: caller.id })
      return
    }
    case 'owner': {
      const caller = await who(req)
      if (caller.role !== 'owner') throw new HttpError(403, 'Only the owner can do that.')
      assign(req, 'actor', caller)
      if (security.rateLimit) applyRateLimit({ req, policy: security.rateLimit, actorId: caller.id })
      return
    }
    case 'bot': {
      const caller = await who(req)
      assign(req, 'actor', caller)
      const botId = await resolveBotId({ req, source: security.source })
      if (botId) {
        await checkBotAccess({ actor: caller, botId, level: security.level })
        assign(req, 'botId', botId)
      }
      if (security.rateLimit) applyRateLimit({ req, policy: security.rateLimit, actorId: caller.id })
      return
    }
    case 'connection': {
      const caller = await who(req)
      assign(req, 'actor', caller)
      if (security.level === 'manage') {
        const id = readRecord(req.params)[security.paramKey]
        if (typeof id === 'string') {
          const row = await db.selectFrom('connection').select(['id', 'owner_id']).where('id', '=', id).executeTakeFirst()
          if (!row) throw new HttpError(404, 'That connection doesn\'t exist. It may have been deleted.')
          if (!isAdmin(caller) && row.owner_id !== caller.id) throw new HttpError(403, 'Only the person who added this connection or an admin can change or delete it.')
        }
      }
      return
    }
  }
}

async function resolveBotId({ req, source }: { req: FastifyRequest; source: BotSource }): Promise<string | undefined> {
  if (source.from === 'param') return readString(req.params, source.key ?? 'id')
  if (source.from === 'query') return readString(req.query, source.key ?? 'agentId')
  if (source.from === 'body') return readString(req.body, source.key ?? 'agentId')
  const id = readString(req.params, source.paramKey ?? 'id')
  if (!id) return undefined
  if (source.table === 'thread') {
    const thread = await db.selectFrom('thread').select('agent_id').where('id', '=', id).executeTakeFirst()
    if (thread) return thread.agent_id
    const bot = await db.selectFrom('agent').select('id').where('id', '=', id).executeTakeFirst()
    if (bot) return bot.id
    throw new HttpError(404, 'That chat doesn\'t exist. It or its bot may have been deleted.')
  }
  const row = await db.selectFrom(source.table).select('agent_id').where('id', '=', id).executeTakeFirst()
  if (!row) throw new HttpError(404, missingMessage(source.table))
  return row.agent_id
}

async function checkBotAccess({ actor, botId, level }: { actor: Caller; botId: string; level: BotAccessLevel }): Promise<void> {
  if (level === 'visible') return botService.requireVisible({ actor, id: botId })
  if (level === 'use') {
    await botService.requireUse({ actor, id: botId })
    return
  }
  await botService.requireOwner({ actor, id: botId })
}

function applyRateLimit({ req, policy, actorId }: { req: FastifyRequest; policy: RateLimitPolicy; actorId?: string }): void {
  if ('exempt' in policy) return
  const keys = policy.by.flatMap((part) => keyFor({ req, part, bucket: policy.bucket, actorId }))
  if (!keys.length) return
  try {
    rateLimit({ keys, max: policy.max, windowMs: policy.windowMs })
  } catch (err) {
    if (policy.onLimit === 'mark' && err instanceof HttpError && err.status === 429) {
      req.rateLimited = true
      return
    }
    throw err
  }
}

function keyFor({ req, part, bucket, actorId }: { req: FastifyRequest; part: RateLimitKey; bucket: string; actorId?: string }): string[] {
  if (part === 'ip') return [`${bucket}:ip:${clientOf(req)}`]
  if (part === 'actor') return actorId ? [`${bucket}:actor:${actorId}`] : []
  if (part === 'email') {
    const email = normalizeEmail(readRecord(req.body).email)
    return email ? [`${bucket}:email:${email}`] : []
  }
  if (part === 'param:id') {
    const id = readString(req.params, 'id')
    return id ? [`${bucket}:id:${id}`] : []
  }
  const token = readString(req.params, 'token')
  return token ? [`${bucket}:tok:${token.slice(0, 32)}`] : []
}

function missingMessage(table: 'channel' | 'routine' | 'webhook' | 'agent_key' | 'ask'): string {
  if (table === 'channel') return 'That channel doesn\'t exist. It may have been disconnected.'
  if (table === 'routine') return 'There\'s no routine with that id.'
  if (table === 'webhook') return 'That webhook doesn\'t exist.'
  if (table === 'agent_key') return 'That key doesn\'t exist. It may have been removed.'
  return 'That request doesn\'t exist.'
}

function readRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? value as Record<string, unknown> : {}
}

function readString(value: unknown, key: string): string | undefined {
  const item = readRecord(value)[key]
  return typeof item === 'string' && item ? item : undefined
}

function assign(req: FastifyRequest, field: 'actor' | 'accountId' | 'botId', value: unknown): void {
  Object.defineProperty(req, field, { value, configurable: true, enumerable: true, writable: true })
}
