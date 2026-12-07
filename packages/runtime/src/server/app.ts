import Fastify from 'fastify'
import websocket from '@fastify/websocket'
import { watchFile } from 'node:fs'
import { config, HOSTING_FILE, readHosting } from './platform/config.ts'
import { orgScope } from './platform/org-scope.ts'
import { db, migrate } from './platform/db.ts'
import { emit, log } from './platform/events.ts'
import { answerErrors, messageOf } from './platform/http-error.ts'
import { webApp } from './platform/web-app.ts'
import { addressOf, saveAddress, writeCaddyfile } from './platform/address.ts'
import { guardProxy } from './platform/cloud-proxy.ts'
import { settings } from './platform/settings.ts'
import { serializerCompiler, validatorCompiler, type ZodTypeProvider } from 'fastify-type-provider-zod'
import { adminController, healthController, machineController, updateController } from './admin/admin-controller.ts'
import { agentController } from './agents/agent-controller.ts'
import { memoryController } from './agents/memory-controller.ts'
import { templateController } from './templates/template-controller.ts'
import { eventsController } from './platform/events-controller.ts'
import { skillController } from './agents/skill-controller.ts'
import { agentService } from './agents/agent-service.ts'
import { threadService } from './threads/thread-service.ts'
import { gatewayServer } from './gateway/gateway-server.ts'
import { addressController, googleSignInController, issuerSignInController, inviteController, meController, ownerResetController, passwordResetController, peopleController, installSettingsController, sessionController, setupController } from './team/team-controller.ts'
import { installSettingsService } from './team/install-settings-service.ts'
import { startDurable } from '../core/durable.ts'
import { runSet } from './agents/run-set.ts'
import { phoneController, phoneSignInController } from './team/phone-sign-in-controller.ts'
import { computerController } from './computers/computer-controller.ts'
import { computerService } from './computers/computer-service.ts'
import { listenLocally } from './team/identity.ts'
import { plugins, startPlugins } from '../core/plugins.ts'
import { membersPush } from './team/members-push.ts'
import { teamService } from './team/team-service.ts'
import { cloudController, exportController } from './cloud/cloud-controller.ts'
import { cloudService } from './cloud/cloud-service.ts'
import { subscriptionController } from './models/subscription-controller.ts'

await migrate()
const applyHosting = async (): Promise<void> => {
  if (config.publicUrl && settings.address() !== addressOf(config.publicUrl)) await saveAddress(addressOf(config.publicUrl))
  await teamService.pinOwner()
}
if (!config.cloud) {
  await applyHosting()
  watchFile(HOSTING_FILE, { interval: 1000 }, () => {
    if (!readHosting()) return
    emit({ name: 'hosting.changed' })
    void applyHosting().catch((err: unknown) => log.warn({ event: 'hosting.apply_failed', error: messageOf(err) }))
  })
  writeCaddyfile()
}
await computerService.boot()

const app = Fastify({ rewriteUrl: orgScope.rewriteUrl, logger: false, bodyLimit: 1 << 20, trustProxy: (address: string, hop: number) => hop === 0 && (config.behindProxy || address === '127.0.0.1'), forceCloseConnections: true }).withTypeProvider<ZodTypeProvider>()
answerErrors(app)
orgScope.hooks(app)
guardProxy(app)
app.setValidatorCompiler(validatorCompiler)
app.setSerializerCompiler(serializerCompiler)
app.addHook('onSend', async (_req, reply) => {
  reply.header('referrer-policy', 'no-referrer').header('x-frame-options', 'DENY').header('x-openhut-build', config.build)
})

await app.register(websocket, { options: { maxPayload: 1 << 20 } })
await app.register(healthController, { prefix: '/health' })
await app.register(healthController, { prefix: '/api/health' })
await app.register(machineController, { prefix: '/api' })
await app.register(cloudController, { prefix: '/api/cloud' })
if (!config.cloud) await app.register(exportController, { prefix: '/api/export' })
await app.register(meController, { prefix: '/api/me' })
await app.register(subscriptionController, { prefix: '/api/me/subscriptions' })
await app.register(setupController, { prefix: '/api/setup' })
await app.register(ownerResetController, { prefix: '/api/owner-resets' })
await app.register(addressController, { prefix: '/api/addresses' })
await app.register(peopleController, { prefix: '/api/people' })
await app.register(sessionController, { prefix: '/api/sessions' })
await app.register(inviteController, { prefix: '/api/invites' })
await app.register(passwordResetController, { prefix: '/api/password-resets' })
await app.register(googleSignInController, { prefix: '/api/google-sign-in' })
await app.register(issuerSignInController, { prefix: '/api/oidc-sign-in' })
await app.register(phoneSignInController, { prefix: '/api/phone-sign-ins' })
await app.register(phoneController, { prefix: '/api/phones' })
await app.register(installSettingsController, { prefix: '/api/install-settings' })
await app.register(computerController, { prefix: '/api/computers' })
await app.register(agentController, { prefix: '/api/agents' })
await app.register(skillController, { prefix: '/api/skills' })
await app.register(memoryController, { prefix: '/api/memories' })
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
await gatewayServer.start().catch(async (err: unknown) => {
  log.error({ event: 'gateway.bind_failed', port: config.gatewayPort, error: messageOf(err) })
  await agentService.stopAll()
  process.exit(1)
})
await startDurable()
await runSet.start()
await agentService.boot()
threadService.startArchiving()
startPlugins()
installSettingsService.startUsageData()
membersPush.start()
cloudService.start()
