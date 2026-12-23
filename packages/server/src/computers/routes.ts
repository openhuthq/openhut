import '@fastify/websocket'
import { readFileSync } from 'node:fs'
import type { FastifyRequest } from 'fastify'
import * as z from 'zod/mini'
import { JoinComputer, UpdateComputer } from '@openhut/common/computers.ts'
import { SETUP } from '@openhut/runtime/contract.ts'
import { config } from '../server/platform/config.ts'
import { HttpError } from '../server/platform/http-error.ts'
import { IdParams, listOf } from '../server/platform/responses.ts'
import { defineController, RateLimits, securityAccess } from '../server/platform/security-access.ts'
import { computers, serverUrl } from './computers.ts'

const script = readFileSync(new URL('../../../runtime/install/connect.sh', import.meta.url), 'utf8')
const RELEASED = /^([a-z0-9.:/_-]+)@sha256:[0-9a-f]{64}$/

export const computersController = defineController(async (app) => {
  app.get('/', { config: { security: securityAccess.member() } }, async (req) => listOf({ req, data: await computers.list() }))
  app.post('/links', { config: { security: securityAccess.admin() } }, async (req) => {
    release()
    return computers.command({ actor: req.actor })
  })
  app.patch('/:id', UpdateRequest, async (req) => computers.rename({ actor: req.actor, id: req.params.id, ...req.body }))
  app.delete('/:id', OneRequest, async (req) => computers.remove({ actor: req.actor, id: req.params.id }))
})

// What a computer itself calls. It is outside every org's path: the code or key says whose it is.
export const connectController = defineController(async (app) => {
  app.get('/', { config: { security: securityAccess.public(RateLimits.computerSetup) } }, async (_req, reply) => {
    const { repo } = release()
    const filled = script.replaceAll('@SERVER@', serverUrl()).replaceAll('@REPO@', repo).replaceAll('@SETUP@', String(SETUP))
    return reply.type('text/plain; charset=utf-8').header('cache-control', 'no-store').send(filled)
  })
  app.get('/version', { config: { security: securityAccess.public(RateLimits.computerVersion) } }, async (_req, reply) =>
    reply.type('text/plain; charset=utf-8').header('cache-control', 'no-store').send(release().image))
  app.post('/join', { config: { security: securityAccess.public(RateLimits.computerSetup) }, schema: { body: JoinComputer } }, async (req) => computers.join(req.body))
  app.get('/link', { websocket: true, config: { security: securityAccess.websocket('computer') } }, (socket, req) => computers.hold({ key: keyOf(req), socket }).catch(() => socket.close(1011)))
  app.get('/calls/:call', { websocket: true, config: { security: securityAccess.websocket('computer') }, schema: { params: CallParams } }, (socket, req) =>
    computers.take({ key: keyOf(req), call: req.params.call, socket }).catch(() => socket.close(1011)))
})

function release(): { image: string; repo: string } {
  const repo = RELEASED.exec(config.runtimeImage)?.[1]
  if (!repo) throw new HttpError(409, 'This build of OpenHut can’t connect computers. Update OpenHut and try again.')
  return { image: config.runtimeImage, repo }
}

const keyOf = (req: FastifyRequest): string => /^Bearer (ohk_[\w-]{16,64})$/.exec(String(req.headers.authorization ?? ''))?.[1] ?? ''

const CallParams = z.object({ call: z.string().check(z.regex(/^call_[\w-]{16,64}$/)) })
const OneRequest = { config: { security: securityAccess.admin() }, schema: { params: IdParams } }
const UpdateRequest = { config: { security: securityAccess.admin() }, schema: { params: IdParams, body: UpdateComputer } }
