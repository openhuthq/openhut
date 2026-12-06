import { randomBytes } from 'node:crypto'
import type { FastifyRequest } from 'fastify'
import { config } from '../platform/config.ts'
import { HttpError } from '../platform/http-error.ts'
import { sameSecret } from '../platform/secrets.ts'
import { settings } from '../platform/settings.ts'
import { requireAdmin, who } from '../team/identity.ts'

export const adminToken = {
  current: (): string | undefined => settings.adminToken() ?? config.adminToken,

  async require(req: FastifyRequest): Promise<void> {
    const given = /^Bearer (\S{20,200})$/.exec(req.headers.authorization ?? '')?.[1]
    const expected = adminToken.current()
    if (!given || !expected || !sameSecret({ given, expected })) throw new HttpError(401, 'Send this install\'s admin token as a Bearer token.')
  },

  async rotate(req: FastifyRequest): Promise<{ object: 'admin_token'; token: string }> {
    const caller = await who(req).catch(() => undefined)
    if (caller) requireAdmin(caller)
    else await adminToken.require(req)
    const token = `oha_${randomBytes(32).toString('base64url')}`
    await settings.setAdminToken(token)
    return { object: 'admin_token', token }
  },
}
