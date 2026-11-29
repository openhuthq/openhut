import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import * as z from 'zod'
import { AddTaskNote, UpdateTask } from '@openhut/common/tasks.ts'
import { rateLimit } from '../../server/platform/rate-limit.ts'
import { IdParams, listOf } from '../../server/platform/responses.ts'
import { who } from '../../server/team/identity.ts'
import { taskService } from './service.ts'

export const taskController: FastifyPluginAsyncZod = async (app) => {
  app.get('/', ListRequest, async (req) => listOf({ req, data: await taskService.list({ actor: await who(req), agentId: req.query.agent }) }))
  app.get('/:id', { schema: { params: IdParams } }, async (req) => taskService.detail({ actor: await who(req), id: req.params.id }))
  app.patch('/:id', UpdateRequest, async (req) => taskService.setState({ actor: await who(req), id: req.params.id, state: req.body.state }))
  app.post('/:id/notes', NoteRequest, async (req) => {
    const actor = await who(req)
    rateLimit({ keys: [`task-note:${actor.id}`], max: 60 })
    return taskService.addNote({ actor, id: req.params.id, text: req.body.text })
  })
}

const ListRequest = { schema: { querystring: z.object({ agent: z.string().max(60) }) } }
const UpdateRequest = { schema: { params: IdParams, body: UpdateTask } }
const NoteRequest = { schema: { params: IdParams, body: AddTaskNote } }
