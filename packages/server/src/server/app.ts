import { createServer } from 'node:http'
import Fastify from 'fastify'
import websocket from '@fastify/websocket'
import { config } from './platform/config.ts'
import { orgScope } from './platform/org-scope.ts'
import { oldPath } from './platform/old-paths.ts'
import { db, migrate } from './platform/db.ts'
import { emit, log } from './platform/events.ts'
import { answerErrors, messageOf } from './platform/http-error.ts'
import { enforceSecurity } from './platform/security.ts'
import { webApp } from './platform/web-app.ts'
import { settings } from './platform/settings.ts'
import { publicAddress, writeCaddyfile } from './platform/address.ts'
import { serializerCompiler, validatorCompiler, type ZodTypeProvider } from 'fastify-type-provider-zod'
import { adminController, backupController, healthController, updateController } from './admin/admin-controller.ts'
import { botController } from './bots/bot-controller.ts'
import { memoryController } from './bots/memory-controller.ts'
import { templateController } from './templates/template-controller.ts'
import { eventsController } from './platform/events-controller.ts'
import { skillController } from './bots/skill-controller.ts'
import { botService } from './bots/bot-service.ts'
import { threadService } from './threads/thread-service.ts'
import { gatewayServer } from './gateway/gateway-server.ts'
import { authController } from './team/auth-controller.ts'
import { addressController, inviteController, meController, ownerResetController, passwordResetController, peopleController, installSettingsController, sessionController, setupController } from './team/team-controller.ts'
import { rawEvents } from './team/raw-events.ts'
import { usageController } from './team/usage-controller.ts'
import { startDurable } from '../core/durable.ts'
import { phoneController, phoneSignInController } from './team/phone-sign-in-controller.ts'
import { listenLocally } from './team/identity.ts'
import { plugins, startPlugins } from '../core/plugins.ts'
import { computersController, connectController } from '../computers/routes.ts'
import { livePreviews } from '../plugins/artifacts/live.ts'

await migrate()
writeCaddyfile()

const app = Fastify({ serverFactory: (handler) => livePreviews.attach(createServer((req, res) => {
  if (livePreviews.serve(req, res)) return
  const gateway = config.cloud || settings.address() ? /^\/gateway(\/.*)$/.exec(req.url ?? '') : null
  if (!gateway) return handler(req, res)
  req.url = gateway[1]
  gatewayServer.serve(req, res)
})), rewriteUrl: (req) => oldPath(orgScope.rewriteUrl(req)), logger: false, bodyLimit: 1 << 20, trustProxy: (address: string, hop: number) => hop === 0 && (config.behindProxy || address === '127.0.0.1'), forceCloseConnections: true }).withTypeProvider<ZodTypeProvider>()
answerErrors(app)
enforceSecurity(app)
orgScope.hooks(app)
app.setValidatorCompiler(validatorCompiler)
app.setSerializerCompiler(serializerCompiler)
app.addHook('onSend', async (_req, reply) => {
  reply.header('referrer-policy', 'no-referrer').header('x-frame-options', 'DENY').header('x-content-type-options', 'nosniff').header('x-openhut-build', config.build)
  if (config.cloud || publicAddress().startsWith('https://')) reply.header('strict-transport-security', 'max-age=31536000; includeSubDomains')
})

await app.register(websocket, { options: { maxPayload: 1 << 20 } })
await app.register(computersController, { prefix: '/api/computers' })
await app.register(connectController, { prefix: '/connect' })
await app.register(healthController, { prefix: '/health' })
await app.register(healthController, { prefix: '/api/health' })
await app.register(meController, { prefix: '/api/me' })
await app.register(usageController, { prefix: '/api/usage' })
await app.register(setupController, { prefix: '/api/install' })
await app.register(ownerResetController, { prefix: '/api/owner-resets' })
await app.register(addressController, { prefix: '/api/address' })
await app.register(backupController, { prefix: '/api/backups' })
await app.register(peopleController, { prefix: '/api/members' })
await app.register(sessionController, { prefix: '/api/sessions' })
await app.register(inviteController, { prefix: '/api/invites' })
await app.register(passwordResetController, { prefix: '/api/password-resets' })
await app.register(authController)
await app.register(phoneSignInController, { prefix: '/api/phone-codes' })
await app.register(phoneController, { prefix: '/api/sessions' })
await app.register(installSettingsController, { prefix: '/api/settings' })
await app.register(botController, { prefix: '/api/bots' })
await app.register(skillController, { prefix: '/api/skills' })
await app.register(memoryController, { prefix: '/api/bots' })
await app.register(templateController, { prefix: '/api/templates' })
for (const plugin of plugins()) {
  for (const [prefix, routes] of Object.entries(plugin.routes?.() ?? {})) await app.register(routes, { prefix })
}
await app.register(adminController, { prefix: '/api/admin' })
await app.register(eventsController, { prefix: '/api/events' })
await app.register(updateController, { prefix: '/api/updates' })

app.setNotFoundHandler(webApp)

if (config.installKind === 'server') await app.listen({ port: config.port, host: config.host })
else await app.ready()
const local = await listenLocally({ server: app.server, path: config.socket })
process.once('SIGTERM', async () => {
  log.info({ event: 'app.stopping' })
  local.close()
  await app.close()
  await db.destroy()
  process.exit(0)
})
emit({ name: 'app.started', properties: { at: config.installKind === 'server' ? config.port : config.socket, build: config.build, version: config.version, kind: config.installKind } })
if (!config.cloud) await gatewayServer.start().catch(async (err: unknown) => {
  log.error({ event: 'gateway.bind_failed', port: config.gatewayPort, error: messageOf(err) })
  await botService.stopAll()
  process.exit(1)
})
await startDurable()
await botService.boot()
if (config.scenario) await (await import('../dev/scenario.ts')).scenario.load(config.scenario)
threadService.startArchiving()
startPlugins()
await rawEvents.start()
