import * as z from 'zod/mini'
import { CompleteAntigravitySignIn, CompleteSeatSignIn, UpdateAdmin } from '@openhut/common/admin/admin.ts'
import { config } from '../platform/config.ts'
import { store } from '../platform/db.ts'
import { HttpError } from '../platform/http-error.ts'
import { upgrade } from '../platform/upgrade.ts'
import { defineController, RateLimits, securityAccess } from '../platform/security-access.ts'
import { adminService } from './admin-service.ts'
import { IdParams } from '../platform/responses.ts'

export const adminController = defineController(async (app) => {
  app.get('/', SignedIn, async () => adminService.status())

  app.get('/seat-usage', SignedIn, async () => adminService.seatUsage())

  app.post('/seat-sign-ins', AdminOnly, async () => adminService.startSeatSignIn())

  app.patch('/seat-sign-ins/:id', CompleteSeatRequest, async (req) => adminService.completeSeatSignIn({ actor: req.actor, id: req.params.id, code: req.body.code }))

  app.post('/codex-sign-ins', AdminOnly, async () => adminService.startCodexSignIn())

  app.get('/codex-sign-ins/:id', { config: { security: securityAccess.admin() }, schema: { params: IdParams } }, async (req) => adminService.checkCodexSignIn({ actor: req.actor, id: req.params.id }))

  app.post('/antigravity-sign-ins', AdminOnly, async () => adminService.startAntigravitySignIn())

  app.patch('/antigravity-sign-ins/:id', CompleteAntigravityRequest, async (req) => adminService.completeAntigravitySignIn({ actor: req.actor, id: req.params.id, code: req.body.code }))

  app.patch('/', UpdateRequest, async (req) => adminService.update({ actor: req.actor, patch: req.body }))
})

export const updateController = defineController(async (app) => {
  app.post('/', StartUpdateRequest, async (req) => adminService.startUpdate({ actor: req.actor, appVersion: req.headers['openhut-app-version'] }))
})

export const backupController = defineController(async (app) => {
  app.post('/', { config: { security: securityAccess.localSocket() } }, async () => {
    if (store.kind !== 'pglite') throw new HttpError(409, 'This server runs on Postgres. Back it up with pg_dump.')
    return { object: 'backup', file: await upgrade.save({ pglite: store.pglite, build: config.build }) }
  })
})

export const healthController = defineController(async (app) => {
  app.get('/', { config: { security: securityAccess.public(RateLimits.health) } }, async (_req, reply) => {
    const health = await adminService.health()
    return reply.status(health.ok ? 200 : 503).send(health)
  })
})

const SignedIn = { config: { security: securityAccess.member() } }
const AdminOnly = { config: { security: securityAccess.admin() } }
const UpdateRequest = { config: { security: securityAccess.admin() }, schema: { body: UpdateAdmin } }
const CompleteSeatRequest = { config: { security: securityAccess.admin() }, schema: { params: IdParams, body: CompleteSeatSignIn } }
const CompleteAntigravityRequest = { config: { security: securityAccess.admin() }, schema: { params: IdParams, body: CompleteAntigravitySignIn } }
const UpdateHeaders = z.looseObject({ 'openhut-app-version': z.optional(z.string()) })
const StartUpdateRequest = { config: { security: securityAccess.admin() }, schema: { headers: UpdateHeaders } }
