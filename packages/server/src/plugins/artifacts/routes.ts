import * as z from 'zod'
import { UpdateArtifact } from '@openhut/common/artifacts.ts'
import { PAPER } from '@openhut/common/page-paper.ts'
import { IdParams } from '../../server/platform/responses.ts'
import { defineController, RateLimits, securityAccess } from '../../server/platform/security-access.ts'
import { artifactService } from './service.ts'

const SANDBOX = 'sandbox allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals; frame-ancestors \'self\''
// A draft may load only what the published app may: apps/gateway.js.
const APP = `${SANDBOX}; default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'`

const NEW_TAB = '<script>addEventListener("click",(e)=>{const a=e.target.closest&&e.target.closest("a[href]");if(a&&!a.target&&a.origin!==location.origin){a.target="_blank";a.rel="noopener"}},true)</script>'

// A draft has no server of its own, so what it reads from /api/app comes from the live app, through the OpenHut page around it.
const LIVE_DATA = `<script>(()=>{const send=window.fetch.bind(window),waiting=new Map();let last=0
addEventListener('message',(e)=>{const said=e.data;if(e.source!==parent||said?.openhut!=='live-data'||!waiting.has(said.id))return;waiting.get(said.id)(new Response([204,205,304].includes(said.status)?null:said.text,{status:said.status,headers:{'content-type':said.type}}));waiting.delete(said.id)})
window.fetch=async(input,init)=>{const url=new URL(input.url??input,document.baseURI);if(!url.pathname.startsWith('/api/app/'))return send(input,init)
if((init?.method??input.method??'GET').toUpperCase()!=='GET'||parent===window)return Response.json({error:'This is a draft, so nothing is saved.'},{status:409})
const id=++last;return new Promise((done)=>{waiting.set(id,done);setTimeout(()=>{if(waiting.delete(id))done(Response.json({error:'The app didn’t answer.'},{status:504}))},35000);parent.postMessage({openhut:'live-data',id,path:url.pathname.slice(8)+url.search},'*')})}})()</script>`

export function withNewTabs(html: string, app = html.includes('/api/app')): string {
  const added = [NEW_TAB, PAPER, ...app ? [LIVE_DATA] : []].filter((script) => !html.includes(script)).join('')
  const at = /<head[^>]*>|<!doctype[^>]*>/i.exec(html)
  return at ? html.slice(0, at.index + at[0].length) + added + html.slice(at.index + at[0].length) : added + html
}

export const artifactController = defineController(async (app) => {
  app.get('/', ListRequest, async (req) => artifactService.list({ actor: req.actor, botId: req.query.agent }))
  app.get('/:id', { config: { security: securityAccess.member() }, schema: { params: IdParams } }, async (req) => artifactService.view({ actor: req.actor, id: req.params.id }))
  app.patch('/:id', UpdateRequest, async (req) => artifactService.update({ actor: req.actor, id: req.params.id, patch: req.body }))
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
    reply.header('content-type', file.type).header('x-content-type-options', 'nosniff').header('cache-control', 'private, no-cache').header('access-control-allow-origin', '*')
      .header('content-security-policy', pdf ? 'frame-ancestors \'self\'' : file.app ? APP : SANDBOX)
    if (file.kind === 'file') reply.header('content-disposition', `attachment; filename="${file.name.replace(/[^\w.-]/g, '_')}"`)
    else if (pdf) reply.header('content-disposition', 'inline')
    return reply.send(file.type.startsWith('text/html') ? withNewTabs(Buffer.from(file.body).toString(), file.app || undefined) : Buffer.from(file.body))
  })
})

const ListRequest = { config: { security: securityAccess.member() }, schema: { querystring: z.object({ agent: z.string().max(60) }) } }
const UpdateRequest = { config: { security: securityAccess.member() }, schema: { params: IdParams, body: UpdateArtifact } }
const FileRequest = { config: { security: securityAccess.public(RateLimits.artifactFile) }, schema: { params: z.object({ id: z.string().max(60), sig: z.string().max(100), '*': z.string().max(400) }) } }
