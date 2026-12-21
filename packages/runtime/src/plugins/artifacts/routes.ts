import * as z from 'zod'
import { KeepAwake, UpdateArtifact } from '@openhut/common/artifacts.ts'
import { IdParams } from '../../server/platform/responses.ts'
import { defineController, RateLimits, securityAccess } from '../../server/platform/security-access.ts'
import { artifactService } from './service.ts'

export const SANDBOX = 'sandbox allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals; frame-ancestors \'self\''

const NEW_TAB = '<script>addEventListener("click",(e)=>{const a=e.target.closest&&e.target.closest("a[href]");if(a&&!a.target&&a.origin!==location.origin){a.target="_blank";a.rel="noopener"}},true)</script>'

export function withNewTabs(html: string): string {
  const at = /<head[^>]*>|<!doctype[^>]*>/i.exec(html)
  return at ? html.slice(0, at.index + at[0].length) + NEW_TAB + html.slice(at.index + at[0].length) : NEW_TAB + html
}

export const artifactController = defineController(async (app) => {
  app.get('/', ListRequest, async (req) => artifactService.list({ actor: req.actor, botId: req.query.agent }))
  app.get('/:id', { config: { security: securityAccess.member() }, schema: { params: IdParams } }, async (req) => artifactService.view({ actor: req.actor, id: req.params.id }))
  app.patch('/:id', UpdateRequest, async (req) => artifactService.update({ actor: req.actor, id: req.params.id, patch: req.body }))
  app.patch('/:id/live', { config: { security: securityAccess.member() }, schema: { params: IdParams, body: KeepAwake } }, async (req) => artifactService.keepAwake({ actor: req.actor, id: req.params.id, awake: req.body.awake }))
  app.post('/:id/links', { config: { security: securityAccess.member() }, schema: { params: IdParams } }, async (req) => artifactService.resetLink({ actor: req.actor, id: req.params.id }))
  app.delete('/:id', { config: { security: securityAccess.member() }, schema: { params: IdParams } }, async (req, reply) => {
    await artifactService.remove({ actor: req.actor, id: req.params.id })
    return reply.status(204).send()
  })
})

export const shareController = defineController(async (app) => {
  app.get('/:token', { config: { security: securityAccess.public(RateLimits.sharedArtifact) }, schema: { params: z.object({ token: z.string().max(100) }) } }, async (req) => artifactService.shared({ token: req.params.token }))
})

export const fileController = defineController(async (app) => {
  app.addHook('onSend', async (_req, reply) => { reply.removeHeader('x-frame-options') })
  app.get('/:id/:sig/*', FileRequest, async (req, reply) => {
    const file = await artifactService.file({ id: req.params.id, sig: req.params.sig, path: req.params['*'] })
    const pdf = file.type === 'application/pdf'
    reply.header('content-type', file.type).header('x-content-type-options', 'nosniff').header('cache-control', 'private, no-cache')
      .header('content-security-policy', pdf ? 'frame-ancestors \'self\'' : SANDBOX)
    if (file.kind === 'file') reply.header('content-disposition', `attachment; filename="${file.name.replace(/[^\w.-]/g, '_')}"`)
    else if (pdf) reply.header('content-disposition', 'inline')
    return reply.send(file.type.startsWith('text/html') ? withNewTabs(Buffer.from(file.body).toString()) : Buffer.from(file.body))
  })
})

const ListRequest = { config: { security: securityAccess.member() }, schema: { querystring: z.object({ agent: z.string().max(60) }) } }
const UpdateRequest = { config: { security: securityAccess.member() }, schema: { params: IdParams, body: UpdateArtifact } }
const FileRequest = { config: { security: securityAccess.public(RateLimits.artifactFile) }, schema: { params: z.object({ id: z.string().max(60), sig: z.string().max(100), '*': z.string().max(400) }) } }
