import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import * as z from 'zod/mini'
import { clientOf, rateLimit } from '../platform/rate-limit.ts'
import { IdParams, listOf } from '../platform/responses.ts'
import { sitePath } from '../platform/address.ts'
import { setSessionCookie, who } from './identity.ts'
import { phoneSignInService } from './phone-sign-in-service.ts'

export const phoneSignInController: FastifyPluginAsyncZod = async (app) => {
  app.post('/', { schema: { body: z.optional(z.nullable(CodeBody)) } }, async (req) => phoneSignInService.create({ actor: await who(req), days: req.body?.days }))

  app.get('/:token', { schema: { params: TokenParams } }, async (req, reply) => {
    const session = await Promise.resolve().then(() => {
      rateLimit({ keys: [`phone:${clientOf(req)}`], max: 30 })
      return phoneSignInService.redeem({ token: req.params.token, userAgent: req.headers['user-agent'] })
    }).catch(() => undefined)
    if (!session) return reply.redirect(sitePath('/login?error=phone'))
    await setSessionCookie({ reply, token: session })
    return reply.redirect(sitePath('/'))
  })
}

export const phoneController: FastifyPluginAsyncZod = async (app) => {
  app.get('/', async (req) => listOf({ req, data: await phoneSignInService.list({ actor: await who(req) }) }))
  app.delete('/:id', { schema: { params: IdParams } }, async (req) => phoneSignInService.remove({ actor: await who(req), id: req.params.id }))
}

const CodeBody = z.object({ days: z.optional(z.int().check(z.gte(1), z.lte(90))) })
const TokenParams = z.object({ token: z.string().check(z.maxLength(100)) })
