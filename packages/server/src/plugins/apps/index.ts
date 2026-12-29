import { readFileSync } from 'node:fs'
import { sql } from 'kysely'
import { z } from 'zod'
import { ask } from '../../core/asks.ts'
import { AskDescription, defineAsk, definePlugin, defineTool } from '../../core/plugin.ts'
import { sitePath } from '../../server/platform/address.ts'
import { defineController, securityAccess } from '../../server/platform/security-access.ts'
import { finishHosting, startHosting, tokenPage } from '../connections/cloudflare.ts'
import { isAdmin } from '../../server/team/identity.ts'
import { APP_NAME, appTitle, assignBot, botApp, botApps, choices, connect, createApp, deleteApp, deployCommit, gitAccess, listApps, liveData, mayAskToPublish, ownSignIn, ownToken, publish, publishByHand, publishDraft, publishStatus, requestPublish, review, setAppKey, setSignIn, signInWays, startRenewal, summary, takeDown, useApp, writeKey } from './apps.ts'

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
const appPath = z.string().max(2000).regex(/^\/[^\s#]*$/)
const Draft = z.object({ appId: id, ver: z.number().int().positive(), artifactId: z.string().max(60) })
const OneApp = z.object({ appId: id })
const release = z.object({ release: z.string().min(1).max(100), host: z.hostname() })

export const appsController = defineController(async (app) => {
  app.addHook('onSend', async (_, reply) => {
    reply.header('cache-control', 'no-store').header('referrer-policy', 'no-referrer')
  })
  app.get('/', { config: member }, req => listApps(req.actor))
  app.post('/', { config: member, schema: { body: z.object({ name: z.string().trim().min(1).max(APP_NAME) }).strict() } }, (req) => createApp({ actor: req.actor, name: req.body.name }))
  app.post('/authorize', { config, schema: { body: z.object({ id: draft, signIn: z.boolean().default(false) }) } }, (req) =>
    req.body.signIn && tokenPage() ? ownSignIn() : startHosting(req.actor.id, req.body.id, req.body.signIn),
  )
  app.post('/token', { config, schema: { body: z.object({ token: z.string().trim().max(1000) }).strict() } }, (req) => ownToken(req.actor.id, req.body.token))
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
    { config, schema: { body: z.object({ ticket, zone: z.string().regex(/^[a-f0-9]{32}$/), signIn: z.boolean().default(false) }) } },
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
  app.get('/live-data', { config: member, schema: { querystring: z.object({ artifact: z.string().max(60), path: appPath }) } }, (req) => liveData({ actor: req.actor, ...req.query }))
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
    (req) => publishByHand({ actor: req.actor.id, id: req.params.id, ...req.body, viewers: [...new Set(req.body.viewers)] }),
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
    description: 'How to make an app for your team, like a checklist, a tracker or a dashboard: how it looks, how it works, its icon and its link. Read it before you build, change or take down one.',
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
    publish_app: defineAsk({
      input: Draft,
      possible: ({ actor }) => isAdmin(actor),
      title: async ({ botId, input }) => `Publish ${await appTitle({ bot: botId, id: input.appId })}`,
      run: async ({ actor, ask: { input } }) => {
        const url = (await publishDraft({ actor, id: input.appId, version: input.ver }))?.url
        return url ? `Version ${input.ver} is live at ${url}.` : `Version ${input.ver} is publishing. Cloudflare is still setting up its address, so list_team_apps has the link in a few minutes.`
      },
    }),
    unpublish_app: defineAsk({
      input: OneApp,
      possible: ({ actor }) => isAdmin(actor),
      title: async ({ botId, input }) => `Unpublish ${await appTitle({ bot: botId, id: input.appId })}`,
      run: async ({ actor, ask: { input } }) => {
        await takeDown({ actor, id: input.appId, remove: false })
        return 'It’s offline. Its saved data stays, and request_publish can put it live again.'
      },
    }),
    delete_app: defineAsk({
      input: OneApp,
      possible: ({ actor }) => isAdmin(actor),
      title: async ({ botId, input }) => `Delete ${await appTitle({ bot: botId, id: input.appId })}`,
      run: async ({ actor, ask: { input } }) => {
        await takeDown({ actor, id: input.appId, remove: true })
        return 'It’s deleted, with its drafts.'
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
        path: appPath.describe('Like /posts?month=2027-01.'),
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
    take_down_app: defineTool({
      description: 'When someone wants an app of yours offline or gone: shows them a card to approve. Unpublish keeps the app and its data, and it can go live again. Delete removes it for good.',
      input: { app: AppKey.shape.app, how: z.enum(['unpublish', 'delete']) },
      run: async ({ app, how }, { bot, origin }) => {
        const { live } = await botApp({ bot: bot.id, id: app })
        if (how === 'unpublish' && !live) return 'It isn’t live, so there is nothing to unpublish.'
        if (!origin || !await mayAskToPublish(bot.id)) return 'Only an admin can do this: in Apps, the app’s **…** menu, or press and hold it on the phone.'
        return how === 'delete'
          ? ask({ kind: 'delete_app', input: { appId: app }, description: 'This removes it for everyone, for good. Its code and data in Cloudflare stay there.', bot, origin })
          : ask({ kind: 'unpublish_app', input: { appId: app }, description: 'It stops working right away for everyone. Its saved data stays. Its keys are deleted.', bot, origin })
      },
    }),
    request_publish: defineTool({
      description: 'Show the person your saved draft on a card with a Publish button. Call it for every new version, and again when they say to publish. Its title is the app’s name: 1 to 3 words, like "Refund desk". Returns one app link.',
      input: { artifact: z.string().max(60), ver: z.number().int().positive(), description: AskDescription.default('Put the new version live for the people who use it.') },
      run: async ({ artifact, ver, description }, { bot, origin }) => {
        const { id: appId, link } = await requestPublish({ bot: bot.id, artifact, version: ver })
        if (!origin || !await mayAskToPublish(bot.id)) return link
        return `${link}\n${await ask({ kind: 'publish_app', input: { appId, ver, artifactId: artifact }, description, bot, origin })}`
      },
    }),
  },
})
