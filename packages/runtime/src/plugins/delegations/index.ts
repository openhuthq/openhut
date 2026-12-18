import * as z from 'zod'
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { definePlugin } from '../../core/plugin.ts'
import { listOf } from '../../server/platform/responses.ts'
import { who } from '../../server/team/identity.ts'
import { delegations, migrate } from './service.ts'

const controller: FastifyPluginAsyncZod = async (app) => {
  app.get('/', ListRequest, async (req) => listOf({ req, data: await delegations.list({ actor: await who(req), parentId: req.query.parent }) }))
}

const ListRequest = { schema: { querystring: z.object({ parent: z.string().max(60) }) } }

export const delegationsPlugin = definePlugin({
  name: 'delegations',
  migrate,
  routes: () => ({ '/api/delegations': controller }),
  afterTurn: ({ threadId, since }) => delegations.startedSince({ parentId: threadId, since }),
})
