import { sql } from 'kysely'
import { z } from 'zod'
import { definePlugin, defineTool } from '../../core/plugin.ts'
import { sitePath } from '../../server/platform/address.ts'
import { defineController, securityAccess } from '../../server/platform/security-access.ts'
import { finishHosting, startHosting } from '../connections/cloudflare.ts'
import { startRenewal, botApps, listApps, choices, connect, publish, publishStatus, requestPublish, review } from './apps.ts'

const id = z.string().regex(/^app_[a-z0-9]{8}$/)
const params = z.object({ id })
const ticket = z.string().startsWith('zones_').max(100)
const config = { security: securityAccess.admin() }
const release = z.object({ release: z.string().max(100), host: z.hostname() })

export const appsController = defineController(async (app) => {
  app.addHook('onSend', async (_, reply) => {
    reply.header('cache-control', 'no-store').header('referrer-policy', 'no-referrer')
  })
  app.get('/', { config: { security: securityAccess.member() } }, req => listApps(req.actor))
  app.post('/authorize', { config, schema: { body: z.object({ id: z.union([id, z.literal('')]) }) } }, (req) =>
    startHosting(req.actor.id, req.body.id),
  )
  app.get(
    '/callback',
    { config, schema: { querystring: z.object({ state: z.string().max(100).regex(/^(?:org_[\w-]+\.)?host_[\w-]+$/), code: z.string().max(4096).optional() }) } },
    async (req, reply) => {
      const result = await finishHosting(req.actor.id, req.query.state, req.query.code)
      const query = new URLSearchParams({
        open: 'team-apps',
        id: result.app,
        ...(result.ticket ? { ticket: result.ticket } : { canceled: '1' }),
      })
      return reply.redirect(sitePath('/work?' + query))
    },
  )
  app.post('/zones', { config, schema: { body: z.object({ ticket }) } }, (req) => choices(req.actor.id, req.body.ticket))
  app.post('/connect', { config, schema: { body: z.object({ ticket, zone: z.string().regex(/^[a-f0-9]{32}$/) }) } }, (req) =>
    connect(req.actor.id, req.body.ticket, req.body.zone),
  )
  app.get('/:id/status', { config, schema: { params } }, (req) => publishStatus(req.params.id))
  app.get('/:id', { config, schema: { params } }, (req) => review(req.params.id))
  app.post(
    '/:id/publish',
    { config, schema: { params, body: release.extend({ viewers: z.array(z.email()).min(1).max(50) }).strict() } },
    (req) => publish(req.actor.id, req.params.id, req.body.release, req.body.host, [...new Set(req.body.viewers)]),
  )
  app.post('/:id/unpublish', { config, schema: { params, body: release.strict() } }, (req) =>
    publish(req.actor.id, req.params.id, req.body.release, req.body.host, null),
  )
})

export const apps = definePlugin({
  name: 'apps',
  start: startRenewal,
  routes: () => ({ '/api/team-apps': appsController }),
  migrate: async (db) => {
    await sql`create table if not exists app_signin (id text primary key, actor text not null, secret text not null, expires timestamptz not null)`.execute(
      db,
    )
    await sql`create table if not exists app_hosting (id text primary key, config text not null)`.execute(db)
    await sql`create table if not exists team_app (
      id text primary key, artifact text not null unique, bot text not null, slug text not null unique,
      title text not null, version integer not null, html text not null, release text not null, viewers text[] not null,
      live integer, resources text not null, lease text, locked_until timestamptz)`.execute(db)
  },
  skill: {
    description: 'Build private team apps, check publication status and find live Cloudflare links.',
    guide:
      'For a live URL or publishing status, call list_team_apps first. Only a returned url is a live link. A private preview is separate. Build on your computer. Save a self-contained index.html under 400 KB with publish_artifact, private, with inline CSS and JavaScript. External requests are blocked. Each signed-in viewer has private JSON storage at /api/state (GET returns null initially, PUT application/json up to 64 KB). Submit its artifact ID and ver with request_publish. Reply with the single app link from request_publish and one short sentence about how to use the app. Never send separate preview or review links. Never ask for credentials or publish on behalf of an admin. Update the same artifact for later releases.',
  },
  tools: {
    list_team_apps: defineTool({
      description: 'Find the live Cloudflare URL and version of this bot’s own team apps. A null URL means there is no published link.',
      input: {},
      run: async (_, { bot }) => JSON.stringify(await botApps(bot.id)),
    }),
    request_publish: defineTool({
      description: 'Prepare a private draft for an admin to publish. Returns one app link.',
      input: { artifact: z.string().max(60), ver: z.number().int().positive() },
      run: ({ artifact, ver }, { bot }) => requestPublish(bot.id, artifact, ver),
    }),
  },
})
