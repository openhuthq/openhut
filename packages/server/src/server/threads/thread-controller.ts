import { CreateThread, DeleteThread, GetThread, ReadHistory, ListThreads, LookUpFiles, MAX_FILE_BYTES, ReadFile, ReadTurn, TurnParams, UpdateThread, RetryReply, SettleMainChat, SendChat, StopThread, UploadFile } from '@openhut/common/threads/thread.ts'
import { botService } from '../bots/bot-service.ts'
import { IdParams, listOf } from '../platform/responses.ts'
import { defineController, securityAccess } from '../platform/security-access.ts'
import { requireSignIn } from '../team/identity.ts'
import { ApproveReply, draftFor, publishReply } from '../../plugins/channels/thread-reply.ts'
import { chat } from '../../plugins/chat/flush.ts'
import { runOf, runs } from '../../plugins/coders/run.ts'
import { delegations } from '../../plugins/delegations/service.ts'
import { inbox } from '../../plugins/inbox/inbox.ts'
import { emit, log } from '../platform/events.ts'
import { messageOf } from '../platform/http-error.ts'
import { threadService } from './thread-service.ts'

const RETRY_WAIT_MS = 3000

export const threadController = defineController(async (app) => {
  const arrived = new WeakMap<object, number>()
  app.addHook('onRequest', async (req) => { arrived.set(req, threadService.tick()) })
  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_req, body, done) => done(null, body))

  app.get('/', ListRequest, async (req) => listOf({ req, data: await threadService.list({ actor: req.actor, agentId: req.query.agentId, archived: req.query.archived === 'true', mine: !!req.query.mine, progress: !!req.query.progress }) }))

  app.post('/', CreateRequest, async (req) => threadService.create({ actor: req.actor, body: req.body }))

  app.get('/:id', GetRequest, async (req) => req.query.messages === 'false' ? threadService.view({ id: req.params.id, actor: req.actor }) : threadService.get({ id: req.params.id, actor: req.actor, includeTasks: true }))

  app.get('/:id/history', HistoryRequest, async (req) => {
    const history = await threadService.history(req.params.id, req.query.before)
    return req.query.before ? history : { ...history, draft: await draftFor(req.params.id, req.actor) }
  })

  app.post('/:id/slack-replies', PublishRequest, async req => publishReply(req.params.id, req.actor, req.body))

  app.patch('/:id', UpdateRequest, async (req) => {
    const { archived, stop, seen, snoozedUntil, ...rest } = req.body
    if (snoozedUntil !== undefined) await threadService.snooze({ actor: req.actor, id: req.params.id, until: snoozedUntil ? new Date(snoozedUntil) : null })
    if (archived && stop) await delegations.stopAll({ actor: req.actor, id: req.params.id })
    if (archived !== undefined) await threadService.archive({ actor: req.actor, id: req.params.id, archived })
    if (seen) await threadService.seen({ actor: req.actor, id: req.params.id })
    return rest.title || rest.progress ? threadService.update({ actor: req.actor, id: req.params.id, ...rest }) : threadService.view({ actor: req.actor, id: req.params.id })
  })

  app.get('/:id/turns/:turnId', ReadTurnRequest, async (req, reply) => threadService.readTurn({ actor: req.actor, id: req.params.id, turnId: req.params.turnId, query: req.query, reply }))

  app.post('/:id/settle', SettleRequest, async (req) => threadService.settleMain({ actor: req.actor, id: req.params.id, lastMessageId: req.body.lastMessageId }))

  app.delete('/:id', DeleteRequest, async (req) => threadService.delete({ actor: req.actor, id: req.params.id, uploads: req.body?.uploads ?? [] }))

  app.post('/:id/messages', ChatRequest, async (req, reply) => {
    const sent = await threadService.chat({ actor: req.actor, id: req.params.id, body: req.body })
    if (sent.said) emit({ name: 'person.asked', properties: { wording: 'own' } })
    if (sent.startedIn) {
      await chat.flush(sent.startedIn).catch((err: unknown) => log.warn({ event: 'thread.chat_failed', thread: sent.startedIn, error: messageOf(err) }))
      return reply.send()
    }
    if (sent.duplicate) return threadService.follow({ after: Promise.resolve(threadService.currentTurn(req.params.id)), reply })
    const after = threadService.nextTurn(req.params.id)
    await (sent.said ? inbox.receive({ botId: sent.agentId, where: req.params.id, said: [sent.said] }) : chat.flush(req.params.id)).catch((err: unknown) => log.warn({ event: 'thread.chat_failed', thread: req.params.id, error: messageOf(err) }))
    return threadService.follow({ after, reply })
  })

  app.post('/:id/retries', RetryRequest, async (req) => {
    const id = await threadService.retryTarget({ actor: req.actor, id: req.params.id, messageId: req.body.messageId })
    const started = threadService.nextTurn(id, RETRY_WAIT_MS)
    await threadService.chat({ actor: req.actor, id, body: { trigger: 'regenerate-message', messageId: req.body.messageId }, at: arrived.get(req) })
    await chat.flush(id).catch((err: unknown) => log.warn({ event: 'thread.retry_failed', thread: id, error: messageOf(err) }))
    await started
    return threadService.get({ id: req.params.id, actor: req.actor, includeTasks: true })
  })

  app.post('/:id/stops', StopRequest, async (req) => {
    const run = await runOf({ threadId: req.params.id })
    if (!run) return threadService.stop({ actor: req.actor, id: req.params.id, botId: req.query.agentId, keep: req.query.keep === 'true', at: arrived.get(req) })
    await botService.requireUse({ actor: req.actor, id: run.lead_id })
    await runs.stop(run)
    return threadService.view({ actor: req.actor, id: req.params.id })
  })

  app.post('/:id/files', UploadRequest, async (req) => threadService.upload({ actor: req.actor, id: req.params.id, file: req.query, body: req.body }))

  app.delete('/:id/files', DeleteFileRequest, async (req) => threadService.removeFile({ actor: req.actor, id: req.params.id, path: req.query.path }))

  app.post('/:id/files/lookups', LookUpRequest, async (req) => listOf({ req, data: await threadService.lookUpFiles({ actor: req.actor, id: req.params.id, paths: req.body.paths }) }))

  app.get('/:id/video', DownloadRequest, async (req, reply) => {
    const src = `files?path=${encodeURIComponent(req.query.path)}#t=0.001`
    return reply.type('text/html; charset=utf-8')
      .header('content-security-policy', "default-src 'none'; media-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'")
      .send(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;background:black}video{width:100vw;height:100vh;display:block}</style><video controls playsinline preload="metadata" src="${src}"></video>`)
  })

  app.get('/:id/files', DownloadRequest, async (req, reply) => threadService.download({ actor: req.actor, id: req.params.id, path: req.query.path, reply }))
})

const ThreadVisible = securityAccess.bot({ level: 'visible', source: { from: 'table', table: 'thread' } })
const ThreadUse = securityAccess.bot({ level: 'use', source: { from: 'table', table: 'thread' } })
const ListRequest = { config: { security: securityAccess.member() }, schema: { querystring: ListThreads } }
const PublishRequest = { config: { security: securityAccess.bot({ level: 'owner', source: { from: 'table', table: 'thread' } }) }, onRequest: requireSignIn, schema: { params: IdParams, body: ApproveReply } }
const HistoryRequest = { config: { security: ThreadVisible }, schema: { params: IdParams, querystring: ReadHistory } }
const GetRequest = { config: { security: ThreadVisible }, schema: { params: IdParams, querystring: GetThread } }
const CreateRequest = { config: { security: securityAccess.member() }, schema: { body: CreateThread } }
const ReadTurnRequest = { config: { security: ThreadVisible }, schema: { params: TurnParams, querystring: ReadTurn } }
const StopRequest = { config: { security: ThreadUse }, schema: { params: IdParams, querystring: StopThread } }
const RetryRequest = { config: { security: ThreadUse }, schema: { params: IdParams, body: RetryReply } }
const UpdateRequest = { config: { security: ThreadVisible }, schema: { params: IdParams, body: UpdateThread } }
const ChatRequest = { config: { security: ThreadUse }, schema: { params: IdParams, body: SendChat } }
const SettleRequest = { config: { security: securityAccess.bot({ level: 'owner', source: { from: 'param' } }) }, schema: { params: IdParams, body: SettleMainChat } }
const DeleteRequest = { config: { security: ThreadUse }, schema: { params: IdParams, body: DeleteThread } }
const UploadRequest = { config: { security: ThreadUse }, onRequest: requireSignIn, bodyLimit: MAX_FILE_BYTES, schema: { params: IdParams, querystring: UploadFile } }
const DeleteFileRequest = { config: { security: ThreadUse }, schema: { params: IdParams, querystring: ReadFile } }
const DownloadRequest = { config: { security: ThreadUse }, schema: { params: IdParams, querystring: ReadFile } }
const LookUpRequest = { config: { security: ThreadUse }, schema: { params: IdParams, body: LookUpFiles } }
