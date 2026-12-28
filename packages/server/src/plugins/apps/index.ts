import { readFileSync } from 'node:fs'
import { sql } from 'kysely'
import { z } from 'zod'
import { ask } from '../../core/asks.ts'
import { AskDescription, defineAsk, definePlugin, defineTool } from '../../core/plugin.ts'
import { sitePath } from '../../server/platform/address.ts'
import { defineController, securityAccess } from '../../server/platform/security-access.ts'
import { finishHosting, startHosting } from '../connections/cloudflare.ts'
import { APP_NAME, appTitle, assignBot, botApps, choices, connect, createApp, deleteApp, deployCommit, gitAccess, listApps, publish, publishStatus, requestPublish, review, setAppKey, setSignIn, signInWays, startRenewal, summary, useApp, writeKey } from './apps.ts'

const id = z.string().regex(/^app_[a-z0-9]{8}$/)
const params = z.object({ id })
const draft = z.union([id, z.literal('')])
const ticket = z.string().startsWith('zones_').max(100)
const config = { security: securityAccess.admin() }
const member = { security: securityAccess.member() }
const KEY_LINE = 'Paste the key, on one line, to save it.'
const keyName = z.string().regex(/^[A-Z][A-Z0-9_]{1,39}$/, 'Use capitals, digits and _, like X_CLIENT_ID.')
const keyValue = z.string({ error: KEY_LINE }).trim().min(1, KEY_LINE).max(4000, KEY_LINE).regex(/^[^\r\n]*$/, KEY_LINE)
const AppKey = z.object({ app: id.describe('Its id from list_team_apps.'), name: keyName.describe('Capitals, digits and _, like X_CLIENT_ID. Your code reads it as this.env.X_CLIENT_ID.') })
const release = z.object({ release: z.string().min(1).max(100), host: z.hostname() })

export const appsController = defineController(async (app) => {
  app.addHook('onSend', async (_, reply) => {
    reply.header('cache-control', 'no-store').header('referrer-policy', 'no-referrer')
  })
  app.get('/', { config: member }, req => listApps(req.actor))
  app.post('/', { config: member, schema: { body: z.object({ name: z.string().trim().min(1).max(APP_NAME) }).strict() } }, (req) => createApp({ actor: req.actor, name: req.body.name }))
  app.post('/authorize', { config, schema: { body: z.object({ id: draft }) } }, (req) =>
    startHosting(req.actor.id, req.body.id),
  )
  app.get(
    '/callback',
    { config, schema: { querystring: z.object({ state: z.string().max(100).regex(/^(?:org_[\w-]+\.)?host_[\w-]+$/), code: z.string().max(4096).optional() }) } },
    async (req, reply) => {
      const result = await finishHosting(req.actor.id, req.query.state, req.query.code)
      const canceled = result.signIn ? await setSignIn(result.grant).catch(() => 'none') : '1'
      const query = new URLSearchParams({
        open: 'team-apps',
        id: result.app,
        ...(result.ticket ? { ticket: result.ticket } : canceled && { canceled }),
      })
      return reply.redirect(sitePath('/apps?' + query))
    },
  )
  app.post('/zones', { config, schema: { body: z.object({ ticket }) } }, (req) => choices(req.actor.id, req.body.ticket))
  app.post(
    '/connect',
    { config, schema: { body: z.object({ ticket, zone: z.string().regex(/^[a-f0-9]{32}$/), id: draft.default(''), signIn: z.boolean().default(false) }) } },
    (req) => connect(req.actor.id, req.body),
  )
  app.get('/git', { config }, gitAccess)
  app.get('/sign-in', { config }, () => signInWays())
  app.get('/:id/status', { config, schema: { params } }, (req) => publishStatus(req.params.id))
  app.get('/:id', { config, schema: { params } }, (req) => review(req.params.id))
  app.delete('/:id', { config, schema: { params, body: release.pick({ release: true }).strict() } }, (req) =>
    deleteApp({ actor: req.actor, id: req.params.id, release: req.body.release }),
  )
  app.patch('/:id', { config: member, schema: { params, body: z.object({ bot: z.string().max(60).regex(/^(?:ag_[a-z0-9]+)?$/) }).strict() } }, (req) =>
    assignBot({ actor: req.actor, id: req.params.id, bot: req.body.bot }),
  )
  app.get('/:id/summary', { config: member, schema: { params } }, (req) => summary({ actor: req.actor, id: req.params.id }))
  app.post('/:id/keys', { config: member, schema: { params } }, (req) => writeKey({ actor: req.actor, id: req.params.id }))
  app.post('/:id/server-keys', { config: member, schema: { params, body: z.object({ name: keyName, value: keyValue }).strict() } }, (req) =>
    setAppKey({ actor: req.actor, id: req.params.id, ...req.body }),
  )
  app.post(
    '/:id/deploys',
    { config: member, schema: { params, body: z.object({ commit: z.string().regex(/^[a-f0-9]{40}$/), people: z.array(z.email().toLowerCase()).min(1).max(50).optional(), from: z.string().trim().min(1).max(60).default('a coding app') }).strict() } },
    (req) => deployCommit({ actor: req.actor, id: req.params.id, ...req.body }),
  )
  app.post(
    '/:id/publish',
    { config, schema: { params, body: release.extend({ address: z.string().trim().toLowerCase().min(1).max(63).optional(), viewers: z.array(z.email()).min(1).max(50) }).strict() } },
    (req) => publish(req.actor.id, req.params.id, req.body.release, req.body.host, [...new Set(req.body.viewers)], undefined, req.body.address),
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
      id text primary key, artifact text unique, bot text not null, owner text, slug text not null unique,
      title text not null, version integer not null, html text not null, release text not null, viewers text[] not null,
      live integer, resources text not null, lease text, locked_until timestamptz)`.execute(db)
    await sql`create table if not exists team_app_address (
      org_id text not null, name text not null, app text not null references team_app(id) on delete cascade, primary key (org_id, name))`.execute(db)
  },
  skill: {
    description: 'How to make an app for your team, like a checklist, a tracker or a dashboard: how it looks, how it works, its icon and its link. Read it before you build or change one.',
    guide: readFileSync(new URL('./GUIDE.md', import.meta.url), 'utf8'),
    files: { 'SERVER.md': readFileSync(new URL('./SERVER.md', import.meta.url), 'utf8') },
  },
  asks: {
    add_app_key: defineAsk({
      input: AppKey,
      answer: z.object({ value: keyValue.meta({ secret: true, description: 'Key' }) }),
      title: async ({ botId, input }) => `Save a key, ${input.name}, in ${await appTitle({ bot: botId, id: input.app })}`,
      run: async ({ actor, ask: { input }, answer }) => {
        await setAppKey({ actor, id: input.app, name: input.name, value: answer.value })
        return `The app has it as this.env.${input.name}. You can’t read it back.`
      },
    }),
  },
  tools: {
    request_app_key: defineTool({
      description: 'Ask for a key that your app’s server code needs, like an API key. The person pastes it in OpenHut, and it goes only to the app. You never see it.',
      input: { ...AppKey.shape, description: AskDescription },
      run: ({ description, ...input }, { bot, origin }) => ask({ kind: 'add_app_key', input, description, bot, origin }),
    }),
    call_app: defineTool({
      description: 'Use an app you look after: send a request to its _server.js. Its App class gets the path you send, with X-OpenHut-Viewer: bot.',
      input: {
        app: AppKey.shape.app,
        method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']).default('GET'),
        path: z.string().max(2000).regex(/^\/[^\s#]*$/).describe('Like /posts?month=2027-01.'),
        body: z.unknown().optional().describe('Sent as JSON.'),
      },
      run: async ({ app, ...call }, { bot }) => {
        const { status, text } = await useApp({ bot: bot.id, id: app, ...call })
        return { text: status + '\n' + text, isError: status >= 400 }
      },
    }),
    list_team_apps: defineTool({
      description: 'Find the id, live Cloudflare URL and version of this bot’s own team apps, and the names of the keys each one holds. A null URL means there is no published link.',
      input: {},
      run: async (_, { bot }) => JSON.stringify(await botApps(bot.id)),
    }),
    request_publish: defineTool({
      description: 'Prepare a private draft for an admin to publish. Its title is the app’s name: 1 to 3 words, like "Refund desk". Returns one app link.',
      input: { artifact: z.string().max(60), ver: z.number().int().positive() },
      run: ({ artifact, ver }, { bot }) => requestPublish({ bot: bot.id, artifact, version: ver }),
    }),
  },
})
