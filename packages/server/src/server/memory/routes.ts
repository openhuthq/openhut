import * as z from 'zod/mini'
import { defineController, securityAccess } from '../platform/security-access.ts'
import { settingsMemory as memory } from './index.ts'

const config = { security: securityAccess.member() }
export const memoryController = defineController(async (app) => {
  app.get('/', { config, schema: { querystring: z.object({ q: z.optional(z.string().check(z.maxLength(500))) }) } }, (req) => req.query.q ? memory.search(req.query.q) : memory.list())
  app.get('/history', { config, schema: { querystring: z.object({ before: z.optional(z.coerce.number()) }) } }, (req) => memory.history(req.query.before))
  app.get('/archive', { config }, (req) => memory.archive(req.actor))
  app.post('/import', { config, schema: { body: z.object({ id: z.string(), entry: z.string() }) } }, (req) => memory.import(req.actor, req.body.id, req.body.entry))
})
