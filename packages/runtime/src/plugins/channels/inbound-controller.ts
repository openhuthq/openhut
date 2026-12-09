import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import { IdParams } from '../../server/platform/responses.ts'
import { inbound } from './inbound.ts'

const BODY_MAX = 1 << 20

export const slackReceiver: FastifyPluginAsyncZod = async (app) => {
  app.removeAllContentTypeParsers()
  app.addContentTypeParser('*', { parseAs: 'buffer', bodyLimit: BODY_MAX }, (_req, body, done) => done(null, body))

  app.post('/:id', IdRequest, async (req) => inbound.slack({ agentId: req.params.id, headers: req.headers, body: Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0) }))
}

export const telegramReceiver: FastifyPluginAsyncZod = async (app) => {
  app.post('/:id', IdRequest, async (req) => inbound.telegram({ agentId: req.params.id, headers: req.headers, body: req.body }))
}

const IdRequest = { schema: { params: IdParams } }
