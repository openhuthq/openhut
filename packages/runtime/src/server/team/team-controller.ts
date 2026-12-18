import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod'
import * as z from 'zod/mini'
import { PASSWORD_MIN, CreateInvite, CreatePasswordReset, CreatePerson, FinishPasswordReset, UpdateMe, UpdatePerson, UpdateInstallSettings } from '@openhut/common/team/team.ts'
import { clearLimits, clientOf, rateLimit } from '../platform/rate-limit.ts'
import { checkAddress, clearAddress, publicAddress, saveAddress } from '../platform/address.ts'
import { deleted, IdParams, listOf } from '../platform/responses.ts'
import { admin, endSession, requireLocal, requireSignIn, sessionAccount, setSessionCookie, who } from './identity.ts'
import { routineService } from '../../plugins/inbox/routines.ts'
import { installSettingsService } from './install-settings-service.ts'
import { teamService } from './team-service.ts'

export const meController: FastifyPluginAsyncZod = async (app) => {
  app.get('/', async (req) => {
    const caller = await who(req)
    const zone = req.headers['openhut-time-zone']
    if (typeof zone === 'string' && zone) await routineService.setTimeZone(zone)
    return teamService.me({ caller })
  })

  app.patch('/', UpdateMeRequest, async (req) => teamService.updateMe({ caller: await who(req), name: req.body.name }))
}

export const setupController: FastifyPluginAsyncZod = async (app) => {
  app.get('/', async () => teamService.setup())
}

export const addressController: FastifyPluginAsyncZod = async (app) => {
  app.get('/', Local, async () => ({ object: 'address', url: publicAddress() }))

  app.post('/', { onRequest: requireLocal, schema: { body: SetAddress } }, async (req) => {
    if (req.body.address === 'clear') await clearAddress()
    else await saveAddress(checkAddress(req.body.address))
    return { object: 'address', url: publicAddress() }
  })
}

export const ownerResetController: FastifyPluginAsyncZod = async (app) => {
  app.post('/', { onRequest: requireLocal, schema: { body: OwnerReset } }, async (req) => {
    clearLimits('login:')
    return teamService.resetOwner(req.body)
  })
}

export const peopleController: FastifyPluginAsyncZod = async (app) => {
  app.get('/', SignedIn, async (req) => listOf({ req, data: await teamService.listPeople() }))

  app.post('/', CreatePersonRequest, async (req, reply) => {
    rateLimit({ keys: [`join:${clientOf(req)}`, `join:${req.body.email}`], max: 20 })
    const { person, token } = await teamService.createPerson({ input: req.body, accountId: await sessionAccount(req) })
    if (token) await setSessionCookie({ reply, token })
    return person
  })

  app.patch('/:id', UpdatePersonRequest, async (req) => teamService.updatePerson({ actor: await who(req), id: req.params.id, role: req.body.role }))

  app.delete('/:id', { schema: { params: IdParams } }, async (req) => teamService.deletePerson({ actor: await who(req), id: req.params.id }))

  app.delete('/:id/two-factor', { schema: { params: IdParams } }, async (req) => teamService.resetTwoFactor({ actor: await admin(req), id: req.params.id }))
}

export const sessionController: FastifyPluginAsyncZod = async (app) => {
  app.delete('/current', async (req, reply) => {
    await endSession({ req, reply })
    return deleted({ id: 'current', object: 'session' })
  })
}

export const inviteController: FastifyPluginAsyncZod = async (app) => {
  app.post('/', CreateInviteRequest, async (req) => teamService.createInvite({ actor: await who(req), role: req.body.role, email: req.body.email }))

  app.get('/', async (req) => listOf({ req, data: await teamService.listInvites({ actor: await who(req) }) }))

  app.delete('/:id', { schema: { params: IdParams } }, async (req) => teamService.deleteInvite({ actor: await who(req), id: req.params.id }))

  app.get('/:token', { schema: { params: TokenParams } }, async (req) => {
    rateLimit({ keys: [`invite:${clientOf(req)}`], max: 60 })
    return teamService.getInvite(req.params)
  })
}

export const passwordResetController: FastifyPluginAsyncZod = async (app) => {
  app.post('/', CreateResetRequest, async (req) => {
    rateLimit({ keys: [`reset:${clientOf(req)}`, `reset:${req.body.email}`], max: 5 })
    return teamService.createPasswordReset(req.body)
  })

  app.patch('/', FinishResetRequest, async (req, reply) => {
    rateLimit({ keys: [`reset:${clientOf(req)}`], max: 20 })
    const { session, token } = await teamService.finishPasswordReset(req.body)
    await setSessionCookie({ reply, token })
    return session
  })
}

export const installSettingsController: FastifyPluginAsyncZod = async (app) => {
  app.get('/', async (req) => installSettingsService.get({ actor: await who(req) }))

  app.patch('/', UpdateInstallSettingsRequest, async (req) => installSettingsService.update({ actor: await who(req), patch: req.body }))

  app.post('/test-emails', async (req) => installSettingsService.sendTestEmail({ actor: await who(req) }))
}

const Local = { onRequest: requireLocal }
const OwnerReset = z.object({ password: z.string().check(z.minLength(PASSWORD_MIN, `Pick a password of at least ${PASSWORD_MIN} characters.`), z.maxLength(200)) })
const SetAddress = z.object({ address: z.string().check(z.maxLength(300)) })
const SignedIn = { onRequest: requireSignIn }
const TokenParams = z.object({ token: z.string().check(z.maxLength(200)) })
const CreatePersonRequest = { schema: { body: CreatePerson } }
const UpdateMeRequest = { schema: { body: UpdateMe } }
const UpdatePersonRequest = { schema: { params: IdParams, body: UpdatePerson } }
const CreateInviteRequest = { schema: { body: CreateInvite } }
const CreateResetRequest = { schema: { body: CreatePasswordReset } }
const FinishResetRequest = { schema: { body: FinishPasswordReset } }
const UpdateInstallSettingsRequest = { schema: { body: UpdateInstallSettings } }
