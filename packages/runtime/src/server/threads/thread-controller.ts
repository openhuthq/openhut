import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { botService } from '../bots/bot-service.ts'
import { CreateThread, DeleteThread, GetThread, ListThreads, LookUpFiles, MAX_FILE_BYTES, MOVED, ReadFile, ReadTurn, TurnParams, UpdateThread, RetryReply, SendChat, StopThread, UploadFile } from '@openhut/common/threads/thread.ts'
import { IdParams, listOf } from '../platform/responses.ts'
import { requireSignIn, who } from '../team/identity.ts'
import { chat } from '../../plugins/chat/flush.ts'
import { runOf, runs } from '../../plugins/coders/run.ts'
import { inbox } from '../../plugins/inbox/inbox.ts'
import { log } from '../platform/events.ts'
import { messageOf } from '../platform/http-error.ts'
import { threadService } from './thread-service.ts'

const RETRY_WAIT_MS = 3000

export const threadController: FastifyPluginAsyncZod = async (app) => {
  const arrived = new WeakMap<object, number>()
  app.addHook('onRequest', async (req) => { arrived.set(req, threadService.tick()) })
  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_req, body, done) => done(null, body))

  app.get('/', ListRequest, async (req) => listOf({ req, data: await threadService.list({ actor: await who(req), archived: req.query.archived === 'true', mine: !!req.query.mine, progress: !!req.query.progress }) }))

  app.post('/', CreateRequest, async (req) => {
    const actor = await who(req)
    const made = await threadService.create({ actor, body: req.body })
    await inbox.receive({ botId: made.agentId, where: made.id, said: [made.said] }).catch((err: unknown) => log.warn({ event: 'thread.chat_failed', thread: made.id, error: messageOf(err) }))
    return threadService.view({ actor, id: made.id })
  })

  app.get('/:id', GetRequest, async (req) => {
    const actor = await who(req)
    await botService.requireVisible({ actor, id: await threadService.botIdOf(req.params.id) })
    return req.query.messages === 'false' ? threadService.view({ id: req.params.id, actor }) : threadService.get({ id: req.params.id, actor })
  })

  app.patch('/:id', UpdateRequest, async (req) => {
    const actor = await who(req)
    const { archived, seen, snoozedUntil, ...rest } = req.body
    if (snoozedUntil !== undefined) await threadService.snooze({ actor, id: req.params.id, until: snoozedUntil ? new Date(snoozedUntil) : null })
    if (archived !== undefined) await threadService.archive({ actor, id: req.params.id, archived })
    if (seen) await threadService.seen({ actor, id: req.params.id })
    return rest.title || rest.progress ? threadService.update({ actor, id: req.params.id, ...rest }) : threadService.view({ actor, id: req.params.id })
  })

  app.get('/:id/turns/:turnId', ReadTurnRequest, async (req, reply) => threadService.readTurn({ actor: await who(req), id: req.params.id, turnId: req.params.turnId, query: req.query, reply }))

  app.delete('/:id', DeleteRequest, async (req) => threadService.delete({ actor: await who(req), id: req.params.id, uploads: req.body?.uploads ?? [] }))

  app.post('/:id/messages', ChatRequest, async (req, reply) => {
    const sent = await threadService.chat({ actor: await who(req), id: req.params.id, body: req.body })
    if (sent.movedTo && sent.said) {
      await inbox.receive({ botId: sent.agentId, where: sent.movedTo, said: [sent.said] }).catch((err: unknown) => log.warn({ event: 'thread.chat_failed', thread: sent.movedTo, error: messageOf(err) }))
      return reply.header(MOVED, sent.movedTo).send()
    }
    if (sent.duplicate) return threadService.follow({ after: Promise.resolve(threadService.currentTurn(req.params.id)), reply })
    const after = threadService.nextTurn(req.params.id)
    await (sent.said ? inbox.receive({ botId: sent.agentId, where: req.params.id, said: [sent.said] }) : chat.flush(req.params.id)).catch((err: unknown) => log.warn({ event: 'thread.chat_failed', thread: req.params.id, error: messageOf(err) }))
    return threadService.follow({ after, reply })
  })

  app.post('/:id/retries', RetryRequest, async (req) => {
    const actor = await who(req)
    const started = threadService.nextTurn(req.params.id, RETRY_WAIT_MS)
    await threadService.chat({ actor, id: req.params.id, body: { trigger: 'regenerate-message', messageId: req.body.messageId }, at: arrived.get(req) })
    await chat.flush(req.params.id).catch((err: unknown) => log.warn({ event: 'thread.retry_failed', thread: req.params.id, error: messageOf(err) }))
    await started
    return threadService.get({ id: req.params.id, actor })
  })

  app.post('/:id/stops', StopRequest, async (req) => {
    const actor = await who(req)
    const run = await runOf({ threadId: req.params.id })
    if (!run) return threadService.stop({ actor, id: req.params.id, botId: req.query.agentId, keep: req.query.keep === 'true', at: arrived.get(req) })
    await botService.requireUse({ actor, id: run.lead_id })
    await runs.stop(run)
    return threadService.view({ actor, id: req.params.id })
  })

  app.post('/:id/files', UploadRequest, async (req) => threadService.upload({ actor: await who(req), id: req.params.id, file: req.query, body: req.body }))

  app.delete('/:id/files', DownloadRequest, async (req) => threadService.removeFile({ actor: await who(req), id: req.params.id, path: req.query.path }))

  app.post('/:id/files/lookups', LookUpRequest, async (req) => listOf({ req, data: await threadService.lookUpFiles({ actor: await who(req), id: req.params.id, paths: req.body.paths }) }))

  app.get('/:id/files', DownloadRequest, async (req, reply) => threadService.download({ actor: await who(req), id: req.params.id, path: req.query.path, reply }))
}

const ListRequest = { schema: { querystring: ListThreads } }
const GetRequest = { schema: { params: IdParams, querystring: GetThread } }
const CreateRequest = { schema: { body: CreateThread } }
const ReadTurnRequest = { schema: { params: TurnParams, querystring: ReadTurn } }
const StopRequest = { schema: { params: IdParams, querystring: StopThread } }
const RetryRequest = { schema: { params: IdParams, body: RetryReply } }
const UpdateRequest = { schema: { params: IdParams, body: UpdateThread } }
const ChatRequest = { schema: { params: IdParams, body: SendChat } }
const DeleteRequest = { schema: { params: IdParams, body: DeleteThread } }
const UploadRequest = { onRequest: requireSignIn, bodyLimit: MAX_FILE_BYTES, schema: { params: IdParams, querystring: UploadFile } }
const DownloadRequest = { schema: { params: IdParams, querystring: ReadFile } }
const LookUpRequest = { schema: { params: IdParams, body: LookUpFiles } }
