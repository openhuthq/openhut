import * as z from 'zod'
import { definePlugin } from '../../core/plugin.ts'
import { listOf } from '../../server/platform/responses.ts'
import { defineController, securityAccess } from '../../server/platform/security-access.ts'
import { delegations, migrate } from './service.ts'

const controller = defineController(async (app) => {
  app.get('/', ListRequest, async (req) => listOf({ req, data: await delegations.list({ actor: req.actor, parentId: req.query.parent }) }))
})

const ListRequest = { config: { security: securityAccess.member() }, schema: { querystring: z.object({ parent: z.string().max(60) }) } }

export const delegationsPlugin = definePlugin({
  name: 'delegations',
  migrate,
  routes: () => ({ '/api/delegations': controller }),
  afterTurn: ({ threadId, taskIds, since }) => delegations.startedSince({ parentIds: taskIds.length ? taskIds : [threadId], since }),
})
