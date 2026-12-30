import { Readable } from 'node:stream'
import * as z from 'zod/mini'
import { CreatePass } from '@openhut/common/team/pass.ts'
import { PASSWORD_MIN, CreateInvite, CreatePasswordReset, CreatePerson, FinishPasswordReset, UpdateMe, UpdatePerson, UpdateInstallSettings } from '@openhut/common/team/team.ts'
import { clearLimits } from '../platform/rate-limit.ts'
import { settings } from '../platform/settings.ts'
import { checkAddress, clearAddress, publicAddress, saveAddress } from '../platform/address.ts'
import { deleted, IdParams, listOf } from '../platform/responses.ts'
import { defineController, RateLimits, securityAccess } from '../platform/security-access.ts'
import { endSession, isAdmin, passFor, sessionAccount, setSessionCookie } from './identity.ts'
import { routineService } from '../../plugins/inbox/routines.ts'
import { exportService } from './export-service.ts'
import { installSettingsService } from './install-settings-service.ts'
import { teamService } from './team-service.ts'

export const meController = defineController(async (app) => {
  app.get('/', { config: { security: securityAccess.member() } }, async (req) => {
    const zone = req.headers['openhut-time-zone']
    if (isAdmin(req.actor) && typeof zone === 'string' && zone && !settings.timeZoneSet()) await routineService.setTimeZone(zone)
    return teamService.me({ caller: req.actor })
  })

  app.patch('/', UpdateMeRequest, async (req) => teamService.updateMe({ caller: req.actor, patch: req.body }))
})

export const setupController = defineController(async (app) => {
  app.get('/', { config: { security: securityAccess.public(RateLimits.publicSetup) } }, async () => teamService.setup())
})

export const addressController = defineController(async (app) => {
  app.get('/', Local, async () => ({ object: 'address', url: publicAddress() }))

  app.post('/', { config: { security: securityAccess.localSocket() }, schema: { body: SetAddress } }, async (req) => {
    if (req.body.address === 'clear') await clearAddress()
    else await saveAddress(checkAddress(req.body.address))
    return { object: 'address', url: publicAddress() }
  })
})

export const ownerResetController = defineController(async (app) => {
  app.post('/', { config: { security: securityAccess.localSocket() }, schema: { body: OwnerReset } }, async (req) => {
    clearLimits('login:')
    return teamService.resetOwner(req.body)
  })
})

export const peopleController = defineController(async (app) => {
  app.get('/', { config: { security: securityAccess.member() } }, async (req) => listOf({ req, data: await teamService.listPeople({ actor: req.actor }) }))

  app.post('/', CreatePersonRequest, async (req, reply) => {
    const { person, token } = await teamService.createPerson({ input: req.body, accountId: await sessionAccount(req) })
    if (token) await setSessionCookie({ reply, token })
    return person
  })

  app.patch('/:id', UpdatePersonRequest, async (req) => teamService.updatePerson({ actor: req.actor, id: req.params.id, role: req.body.role }))

  app.delete('/:id', { config: { security: securityAccess.admin() }, schema: { params: IdParams } }, async (req) => teamService.deletePerson({ actor: req.actor, id: req.params.id }))

  app.delete('/:id/two-factor', { config: { security: securityAccess.admin() }, schema: { params: IdParams } }, async (req) => teamService.resetTwoFactor({ actor: req.actor, id: req.params.id }))
})

export const sessionController = defineController(async (app) => {
  app.delete('/current', { config: { security: securityAccess.public(RateLimits.signOut) } }, async (req, reply) => {
    await endSession({ req, reply })
    return deleted({ id: 'current', object: 'session' })
  })
})

export const passController = defineController(async (app) => {
  app.post('/', CreatePassRequest, async (req) => ({ object: 'pass', pass: await passFor({ actor: req.actor, path: req.body.path }) }))
})

export const exportController = defineController(async (app) => {
  app.get('/', { config: { security: securityAccess.admin() } }, async (_req, reply) => reply
    .header('content-type', 'application/json; charset=utf-8').header('cache-control', 'no-store')
    .header('content-disposition', `attachment; filename="openhut-${new Date().toISOString().slice(0, 10)}.json"`)
    .send(Readable.from(exportService.file())))
})

export const inviteController = defineController(async (app) => {
  app.post('/', CreateInviteRequest, async (req) => teamService.createInvite({ actor: req.actor, role: req.body.role, email: req.body.email }))

  app.get('/', { config: { security: securityAccess.admin() } }, async (req) => listOf({ req, data: await teamService.listInvites({ actor: req.actor }) }))

  app.delete('/:id', { config: { security: securityAccess.admin() }, schema: { params: IdParams } }, async (req) => teamService.deleteInvite({ actor: req.actor, id: req.params.id }))

  app.get('/:token', { config: { security: securityAccess.public(RateLimits.inviteRead) }, schema: { params: TokenParams } }, async (req) => teamService.getInvite(req.params))
})

export const passwordResetController = defineController(async (app) => {
  app.post('/', CreateResetRequest, async (req) => teamService.createPasswordReset(req.body))

  app.patch('/', FinishResetRequest, async (req, reply) => {
    const { session, token } = await teamService.finishPasswordReset(req.body)
    await setSessionCookie({ reply, token })
    return session
  })
})

export const installSettingsController = defineController(async (app) => {
  app.get('/', { config: { security: securityAccess.admin() } }, async (req) => installSettingsService.get({ actor: req.actor }))

  app.patch('/', UpdateInstallSettingsRequest, async (req) => installSettingsService.update({ actor: req.actor, patch: req.body }))

  app.post('/test-emails', { config: { security: securityAccess.admin() } }, async (req) => installSettingsService.sendTestEmail({ actor: req.actor }))
})

const Local = { config: { security: securityAccess.localSocket() } }
const OwnerReset = z.object({ password: z.string().check(z.minLength(PASSWORD_MIN, `Pick a password of at least ${PASSWORD_MIN} characters.`), z.maxLength(200)) })
const SetAddress = z.object({ address: z.string().check(z.maxLength(300)) })
const TokenParams = z.object({ token: z.string().check(z.maxLength(200)) })
const CreatePersonRequest = { config: { security: securityAccess.public(RateLimits.authJoin) }, schema: { body: CreatePerson } }
const UpdateMeRequest = { config: { security: securityAccess.member() }, schema: { body: UpdateMe } }
const UpdatePersonRequest = { config: { security: securityAccess.admin() }, schema: { params: IdParams, body: UpdatePerson } }
const CreatePassRequest = { config: { security: securityAccess.member(RateLimits.passCreate) }, schema: { body: CreatePass } }
const CreateInviteRequest = { config: { security: securityAccess.admin() }, schema: { body: CreateInvite } }
const CreateResetRequest = { config: { security: securityAccess.public(RateLimits.authResetRequest) }, schema: { body: CreatePasswordReset } }
const FinishResetRequest = { config: { security: securityAccess.public(RateLimits.authResetFinish) }, schema: { body: FinishPasswordReset } }
const UpdateInstallSettingsRequest = { config: { security: securityAccess.admin() }, schema: { body: UpdateInstallSettings } }
