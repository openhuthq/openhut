import * as z from 'zod/mini'
import { IdParams, listOf } from '../platform/responses.ts'
import { sitePath } from '../platform/address.ts'
import { defineController, RateLimits, securityAccess } from '../platform/security-access.ts'
import { setSessionCookie } from './identity.ts'
import { phoneSignInService } from './phone-sign-in-service.ts'

export const phoneSignInController = defineController(async (app) => {
  app.post('/', { config: { security: securityAccess.member(RateLimits.phoneCodeCreate) }, schema: { body: z.optional(z.nullable(CodeBody)) } }, async (req) => phoneSignInService.create({ actor: req.actor, days: req.body?.days }))

  app.get('/:token', { config: { security: securityAccess.public(RateLimits.phoneCodeRedeem) }, schema: { params: TokenParams } }, async (req, reply) => {
    if (req.rateLimited) return reply.redirect(sitePath('/login?error=phone'))
    const session = await phoneSignInService.redeem({ token: req.params.token, userAgent: req.headers['user-agent'] }).catch(() => undefined)
    if (!session) return reply.redirect(sitePath('/login?error=phone'))
    await setSessionCookie({ reply, token: session })
    return reply.redirect(sitePath('/'))
  })
})

export const phoneController = defineController(async (app) => {
  app.get('/', { config: { security: securityAccess.member() } }, async (req) => listOf({ req, data: await phoneSignInService.list({ actor: req.actor }) }))
  app.delete('/:id', { config: { security: securityAccess.member() }, schema: { params: IdParams } }, async (req) => phoneSignInService.remove({ actor: req.actor, id: req.params.id }))
})

const CodeBody = z.object({ days: z.optional(z.int().check(z.gte(1), z.lte(90))) })
const TokenParams = z.object({ token: z.string().check(z.maxLength(100)) })
