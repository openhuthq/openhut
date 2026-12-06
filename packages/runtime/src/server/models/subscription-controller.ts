import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import * as z from 'zod/mini'
import { deleted, listOf } from '../platform/responses.ts'
import { who } from '../team/identity.ts'
import { subscriptions, type Plan } from './serve.ts'

export const subscriptionController: FastifyPluginAsyncZod = async (app) => {
  app.get('/', async (req) => listOf({ req, data: (await subscriptions.list({ personId: (await who(req)).id })).map(subscriptionOf) }))

  app.put('/:provider', PutRequest, async (req) => {
    const personId = (await who(req)).id
    await subscriptions.set({ personId, provider: req.params.provider, token: req.body.token })
    return subscriptionOf({ provider: req.params.provider, createdAt: new Date().toISOString() })
  })

  app.delete('/:provider', { schema: { params: ProviderParams } }, async (req) => {
    await subscriptions.remove({ personId: (await who(req)).id, provider: req.params.provider })
    return deleted({ id: req.params.provider, object: 'subscription' })
  })
}

const subscriptionOf = ({ provider, createdAt }: { provider: Plan; createdAt: string }) => ({ id: provider, object: 'subscription' as const, provider, createdAt })

const ProviderParams = z.object({ provider: z.enum(['claude']) })
const PutRequest = { schema: { params: ProviderParams, body: z.object({ token: z.string().check(z.regex(/^\S{20,}$/, 'Paste the token that `claude setup-token` printed.'), z.maxLength(2000)) }) } }
