import { connect } from 'node:tls'
import { checkAddress, saveAddress, servedByProxy } from '../platform/address.ts'
import { telemetryHostname } from '@openhut/common/telemetry.ts'
import type { InstallSettings, UpdateInstallSettings } from '@openhut/common/team/team.ts'
import { config } from '../platform/config.ts'
import { publicAddress } from '../platform/address.ts'
import { db } from '../platform/db.ts'
import { emit } from '../platform/events.ts'
import { HttpError } from '../platform/http-error.ts'
import { settings } from '../platform/settings.ts'
import { smtp } from '../integrations/smtp/smtp.ts'
import { emails } from '../integrations/smtp/templates.ts'
import { connectionService } from '../../plugins/connections/connection-service.ts'
import { sharedGoogleClient } from '../../plugins/connections/google.ts'
import { routineService } from '../../plugins/inbox/routines.ts'
import { requireAdmin, type Caller } from './identity.ts'
import { emailDomain, googleRedirectUri } from './auth.ts'
import { track } from '../platform/track.ts'
import { teamName } from './team-name.ts'

export const installSettingsService = {
  async get({ actor }: { actor: Caller }): Promise<InstallSettings> {
    requireAdmin(actor)
    const google = settings.googleClient()
    const mail = settings.smtp()
    const signIn = settings.signIn()
    return {
      object: 'install_settings',
      allowedDomains: signIn.domains, passwordSignIn: signIn.password,
      address: { url: settings.address() ?? null, certificateUntil: servedByProxy() ? null : await certificateUntil(), proxy: servedByProxy() },
      google: { set: !!google || !!sharedGoogleClient(), signIn: signIn.google, clientId: google?.id ?? null, signInRedirectUri: googleRedirectUri(), connectionsRedirectUri: connectionService.redirectUrl() },
      smtp: { set: !!mail, host: mail?.host ?? null, port: mail?.port ?? null, user: mail?.user || null, from: mail?.from ?? null },
      usageData: settings.sharing(),
      shareHostname: !!settings.sharedHostname(),
      githubFooter: settings.githubFooter(),
      website: settings.website() ?? null,
      name: await teamName() ?? null,
    }
  },

  async update({ actor, patch }: { actor: Caller; patch: UpdateInstallSettings }): Promise<InstallSettings> {
    requireAdmin(actor)
    const wasSharing = settings.sharing()
    const previousName = settings.teamName()
    const previousHost = settings.sharedHostname()
    const hostname = telemetryHostname(patch.address ?? settings.address())
    if (patch.shareHostname && (config.cloud || hostname !== patch.shareHostname || !(patch.usageData ?? wasSharing))) {
      throw new HttpError(400, 'Check the current server address and turn on usage sharing first.', { param: 'shareHostname' })
    }
    if (patch.allowedDomains !== undefined || patch.passwordSignIn !== undefined) {
      if (config.cloud) throw new HttpError(409, 'OpenHut Cloud manages sign-in.')
      if (patch.allowedDomains?.length) {
        const owner = await db.selectFrom('member').innerJoin('account', 'account.id', 'member.account_id').select('account.email').where('member.role', '=', 'owner').executeTakeFirstOrThrow()
        for (const email of [actor.email, owner.email]) {
          const domain = emailDomain(email)
          if (!patch.allowedDomains.includes(domain)) throw new HttpError(400, `Include ${domain} so you and the owner can still sign in.`, { param: 'allowedDomains' })
        }
      }
    }
    if (patch.address !== undefined) await saveAddress(checkAddress(patch.address))
    if (patch.googleClientId !== undefined || patch.googleClientSecret !== undefined) {
      const current = settings.googleClient()
      const id = patch.googleClientId ?? current?.id
      const secret = patch.googleClientSecret ?? current?.secret
      if (!id || !secret) throw new HttpError(400, 'Paste both the client ID and the client secret.', { param: id ? 'googleClientSecret' : 'googleClientId' })
      await settings.setGoogleClient({ id, secret })
    }
    if (patch.smtpHost !== undefined || patch.smtpFrom !== undefined) {
      const current = settings.smtp()
      const host = patch.smtpHost ?? current?.host
      const from = patch.smtpFrom ?? current?.from
      if (!host || !from) throw new HttpError(400, 'Enter the SMTP host and the from address.', { param: host ? 'smtpFrom' : 'smtpHost' })
      await settings.setSmtp({ host, from, port: patch.smtpPort ?? current?.port ?? 587, user: patch.smtpUser ?? current?.user ?? '', password: patch.smtpPassword || (current?.host === host && patch.smtpUser !== '' ? current.password : '') })
    }
    if (patch.googleSignIn !== undefined || patch.passwordSignIn !== undefined || patch.allowedDomains !== undefined) {
      const current = settings.signIn()
      const google = patch.googleSignIn ?? current.google
      const password = patch.passwordSignIn ?? current.password
      const domains = patch.allowedDomains ? [...new Set(patch.allowedDomains)] : current.domains
      if (google && !settings.googleClient()) throw new HttpError(409, 'Add your Google OAuth client first.', { param: 'googleClientId' })
      if (!password && !google && !settings.smtp()) throw new HttpError(409, 'Keep at least one way to sign in. Turn on Google, email links or passwords.')
      await settings.setSignIn({ google, password, domains })
    }
    if (patch.usageData !== undefined) await settings.setSharing(patch.usageData)
    if (patch.shareHostname !== undefined) await settings.setSharedHostname(patch.shareHostname ?? undefined)
    if (patch.usageData === false) await track.forget()
    if (patch.githubFooter !== undefined) await settings.setGithubFooter(patch.githubFooter)
    if (patch.website !== undefined) await settings.setWebsite(patch.website ? websiteOf(patch.website) : null)
    if (patch.name !== undefined) await settings.setTeamName(patch.name)
    if (patch.timeZone !== undefined) await routineService.setTimeZone(patch.timeZone)
    if (!wasSharing || previousName !== settings.teamName() || previousHost !== settings.sharedHostname()) {
      await track.identify()
    }
    emit({ name: 'security.updated', actor, target: { type: 'settings', id: 'security', fields: Object.keys(patch) } })
    return installSettingsService.get({ actor })
  },

  async sendTestEmail({ actor }: { actor: Caller }): Promise<{ object: 'test_email'; to: string }> {
    requireAdmin(actor)
    const server = settings.smtp()
    if (!server) throw new HttpError(409, 'Set up email first.')
    await smtp.send({ server, to: actor.email, ...emails.test(publicAddress()) })
    return { object: 'test_email', to: actor.email }
  },
}

export function websiteOf(text: string): string {
  const url = URL.canParse(text) && /^https?:\/\//i.test(text) ? new URL(text) : URL.canParse(`https://${text}`) ? new URL(`https://${text}`) : undefined
  if (!url || !url.hostname.includes('.')) throw new HttpError(400, 'Enter your website, like example.com.', { param: 'website' })
  return url.origin
}

function certificateUntil(): Promise<string | null> {
  const address = settings.address()
  if (!address) return Promise.resolve(null)
  return new Promise((resolve) => {
    const socket = connect({ host: '127.0.0.1', port: 443, servername: new URL(address).hostname, timeout: 3000 }, () => {
      const until = socket.getPeerCertificate().valid_to
      socket.destroy()
      resolve(until && socket.authorized ? new Date(until).toISOString() : null)
    })
    socket.on('error', () => resolve(null)).on('timeout', () => { socket.destroy(); resolve(null) })
  })
}
