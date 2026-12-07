import type { FastifyRequest } from 'fastify'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import * as z from 'zod/mini'
import { adminToken } from '../admin/admin-token.ts'
import { admin } from '../team/identity.ts'
import { cloudService } from './cloud-service.ts'
import { GithubApp, GoogleClient } from '../platform/settings.ts'

const Secret = z.string().check(z.minLength(20), z.maxLength(500))
const ByToken = { onRequest: adminToken.require }
const BootstrapRequest = { schema: { body: z.object({ bootstrap: Secret, adminToken: Secret, openrouterKey: z.string().check(z.minLength(10), z.maxLength(500)), openrouterLabel: z.string().check(z.maxLength(60)) }) } }
const SecretsRequest = { ...ByToken, schema: { body: z.object({ adminToken: z.optional(Secret), openrouterKey: z.optional(z.string().check(z.minLength(10), z.maxLength(500))), githubApp: z.optional(GithubApp), googleClient: z.optional(GoogleClient) }) } }
const UpdateRequest = { ...ByToken, schema: { body: z.object({ version: z.string().check(z.regex(/^[\w.-]{1,64}$/)) }) } }

export const cloudController: FastifyPluginAsyncZod = async (app) => {
  app.post('/bootstrap', BootstrapRequest, async (req, reply) => {
    await cloudService.bootstrap(req.body)
    return reply.status(204).send()
  })

  app.put('/secrets', SecretsRequest, async (req, reply) => {
    await cloudService.secrets(req.body)
    return reply.status(204).send()
  })

  app.post('/flush', ByToken, async (_req, reply) => {
    await cloudService.flush()
    return reply.status(204).send()
  })

  app.post('/update', UpdateRequest, async (req, reply) => reply.status(202).send(await cloudService.update(req.body)))
}

export const exportController: FastifyPluginAsyncZod = async (app) => {
  app.get('/', { onRequest: byTokenOrAdmin }, async (_req, reply) => {
    const dump = await cloudService.exported()
    return reply.header('content-type', 'application/gzip').header('content-disposition', `attachment; filename="openhut-${new Date().toISOString().slice(0, 10)}.tar.gz"`).send(Buffer.from(await dump.arrayBuffer()))
  })
}

async function byTokenOrAdmin(req: FastifyRequest): Promise<void> {
  if (await adminToken.require(req).then(() => true, () => false)) return
  await admin(req)
}
