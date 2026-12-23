import { IdParams } from '../../server/platform/responses.ts'
import { defineController, RateLimits, securityAccess } from '../../server/platform/security-access.ts'
import { inbound } from './inbound.ts'

const BODY_MAX = 1 << 20

export const slackReceiver = defineController(async (app) => {
  app.removeAllContentTypeParsers()
  app.addContentTypeParser('*', { parseAs: 'buffer', bodyLimit: BODY_MAX }, (_req, body, done) => done(null, body))

  app.post('/:id', SlackRequest, async (req) => inbound.slack({ botId: req.params.id, headers: req.headers, body: Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0) }))
})

export const telegramReceiver = defineController(async (app) => {
  app.post('/:id', TelegramRequest, async (req) => inbound.telegram({ botId: req.params.id, headers: req.headers, body: req.body }))
})

const SlackRequest = { config: { security: securityAccess.webhook({ verifier: 'slack', rateLimit: RateLimits.webhookInbound }) }, schema: { params: IdParams } }
const TelegramRequest = { config: { security: securityAccess.webhook({ verifier: 'telegram', rateLimit: RateLimits.webhookInbound }) }, schema: { params: IdParams } }
