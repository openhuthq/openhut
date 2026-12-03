import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { agentService } from '../agents/agent-service.ts'
import { CreateThread, DeleteThread, ListThreads, LookUpFiles, MAX_FILE_BYTES, MOVED, ReadFile, RenameThread, RetryReply, SendChat, StopThread, UploadFile } from '@openhut/common/threads/thread.ts'
import { IdParams, listOf } from '../platform/responses.ts'
import { requireSignIn, who } from '../team/identity.ts'
import { chat } from '../chat/index.ts'
import { inbox } from '../inbox/inbox.ts'
import { log } from '../platform/events.ts'
import { HttpError, messageOf } from '../platform/http-error.ts'
import { threadService } from './thread-service.ts'

const RETRY_WAIT_MS = 3000

export const threadController: FastifyPluginAsyncZod = async (app) => {
  const arrived = new WeakMap<object, number>()
  app.addHook('onRequest', async (req) => { arrived.set(req, threadService.tick()) })
  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_req, body, done) => done(null, body))

  app.get('/', ListRequest, async (req) => listOf({ req, data: await threadService.list({ actor: await who(req), archived: req.query.archived === 'true', mine: !!req.query.mine }) }))

  app.post('/', CreateRequest, async (req) => {
    const actor = await who(req)
    const made = await threadService.create({ actor, body: req.body })
    await inbox.receive({ agentId: made.agentId, where: made.id, said: [made.said] }).catch((err: unknown) => log.warn({ event: 'thread.chat_failed', thread: made.id, error: messageOf(err) }))
    return threadService.view({ actor, id: made.id })
  })

  app.get('/:id', { schema: { params: IdParams } }, async (req) => {
    const actor = await who(req)
    await agentService.requireVisible({ actor, id: await threadService.agentIdOf(req.params.id) })
    return threadService.get({ id: req.params.id, actor })
  })

  app.patch('/:id', RenameRequest, async (req) => threadService.rename({ actor: await who(req), id: req.params.id, title: req.body.title }))

  app.post('/:id/seen', IdRequest, async (req) => threadService.seen({ actor: await who(req), id: req.params.id }))

  app.get('/:id/stream', { schema: { params: IdParams } }, async (req, reply) => threadService.stream({ actor: await who(req), id: req.params.id, reply }))

  app.delete('/:id', DeleteRequest, async (req) => threadService.delete({ actor: await who(req), id: req.params.id, uploads: req.body?.uploads ?? [] }))

  app.post('/:id/archive', IdRequest, async (req) => threadService.archive({ actor: await who(req), id: req.params.id, archived: true }))

  app.post('/:id/unarchive', IdRequest, async (req) => threadService.archive({ actor: await who(req), id: req.params.id, archived: false }))

  app.post('/:id/chat', ChatRequest, async (req, reply) => {
    const sent = await threadService.chat({ actor: await who(req), id: req.params.id, body: req.body })
    if (sent.movedTo && sent.said) {
      await inbox.receive({ agentId: sent.agentId, where: sent.movedTo, said: [sent.said] }).catch((err: unknown) => log.warn({ event: 'thread.chat_failed', thread: sent.movedTo, error: messageOf(err) }))
      return reply.header(MOVED, sent.movedTo).send()
    }
    if (sent.stopped && sent.said) await inbox.receive({ agentId: sent.agentId, where: req.params.id, said: [sent.said] })
    if (sent.stopped) throw new HttpError(409, sent.stopped)
    if (sent.asleep && sent.said) {
      await inbox.receive({ agentId: sent.agentId, where: req.params.id, said: [sent.said] })
      return reply.send()
    }
    const after = threadService.nextTurn(req.params.id)
    await (sent.said ? inbox.receive({ agentId: sent.agentId, where: req.params.id, said: [sent.said] }) : chat.flush(req.params.id)).catch((err: unknown) => log.warn({ event: 'thread.chat_failed', thread: req.params.id, error: messageOf(err) }))
    return threadService.follow({ id: req.params.id, after, reply })
  })

  app.post('/:id/retry', RetryRequest, async (req) => {
    const actor = await who(req)
    const started = threadService.nextTurn(req.params.id, RETRY_WAIT_MS)
    await threadService.chat({ actor, id: req.params.id, body: { trigger: 'regenerate-message', messageId: req.body.messageId }, at: arrived.get(req) })
    await chat.flush(req.params.id).catch((err: unknown) => log.warn({ event: 'thread.retry_failed', thread: req.params.id, error: messageOf(err) }))
    await started
    return threadService.get({ id: req.params.id, actor })
  })

  app.post('/:id/stop', StopRequest, async (req) => threadService.stop({ actor: await who(req), id: req.params.id, agentId: req.query.agentId, at: arrived.get(req) }))

  app.post('/:id/files', UploadRequest, async (req) => threadService.upload({ actor: await who(req), id: req.params.id, file: req.query, body: req.body }))

  app.delete('/:id/files', DownloadRequest, async (req) => threadService.removeFile({ actor: await who(req), id: req.params.id, path: req.query.path }))

  app.post('/:id/files/lookups', LookUpRequest, async (req) => listOf({ req, data: await threadService.lookUpFiles({ actor: await who(req), id: req.params.id, paths: req.body.paths }) }))

  app.get('/:id/files', DownloadRequest, async (req, reply) => threadService.download({ actor: await who(req), id: req.params.id, path: req.query.path, reply }))
}

const SignedIn = { onRequest: requireSignIn }
const ListRequest = { schema: { querystring: ListThreads } }
const CreateRequest = { schema: { body: CreateThread } }
const IdRequest = { schema: { params: IdParams } }
const StopRequest = { schema: { params: IdParams, querystring: StopThread } }
const RetryRequest = { schema: { params: IdParams, body: RetryReply } }
const RenameRequest = { schema: { params: IdParams, body: RenameThread } }
const ChatRequest = { schema: { params: IdParams, body: SendChat } }
const DeleteRequest = { schema: { params: IdParams, body: DeleteThread } }
const UploadRequest = { onRequest: requireSignIn, bodyLimit: MAX_FILE_BYTES, schema: { params: IdParams, querystring: UploadFile } }
const DownloadRequest = { schema: { params: IdParams, querystring: ReadFile } }
const LookUpRequest = { schema: { params: IdParams, body: LookUpFiles } }
